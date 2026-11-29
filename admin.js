// Configuração da API administrativa.
const API_BASE = "https://caixaseregalos-api.brunociuffo.workers.dev";

// A sessão fica apenas nesta aba do navegador. A senha nunca é armazenada.
let sessionToken = "";
let products = [];
let fileSha = "";
let editingOriginalCode = null;
let pendingDeleteCode = null;

const $ = (id) => document.getElementById(id);
const loginPanel = $("loginPanel");
const adminPanel = $("adminPanel");
const productDialog = $("productDialog");
const confirmDialog = $("confirmDialog");

function setMessage(element, message = "", success = false) {
  element.textContent = message;
  element.classList.toggle("success", success);
}

function setConnection(connected) {
  const status = $("connectionStatus");
  status.textContent = connected ? "Conectado" : "Não conectado";
  status.className = connected ? "status status-ok" : "status status-muted";
  $("logoutButton").classList.toggle("hidden", !connected);
}

async function apiRequest(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
  const response = await fetch(`${API_BASE}${path}`, { ...options, headers });
  let data;
  try { data = await response.json(); }
  catch { throw new Error(`A API retornou uma resposta inesperada (${response.status}).`); }
  if (!response.ok) throw new Error(data.erro || data.detalhe || `Erro HTTP ${response.status}.`);
  return data;
}

async function uploadImage() {
  const id = $("id").value.trim();
  const file = $("imageFile").files[0];
  const message = $("imageUploadMessage");
  const button = $("uploadImageButton");

  try {
    if (!id) {
      throw new Error("Informe o ID da imagem.");
    }

    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) {
      throw new Error("O ID contém caracteres inválidos.");
    }

    if (!file) {
      throw new Error("Selecione uma imagem JPEG.");
    }

    if (file.type !== "image/jpeg") {
      throw new Error("Selecione uma imagem no formato JPEG.");
    }

    if (file.size > 5 * 1024 * 1024) {
      throw new Error("A imagem deve ter no máximo 5 MB.");
    }

    button.disabled = true;
    message.textContent = "Preparando imagem...";

    const imageBase64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = () => {
        const result = String(reader.result);
        resolve(result.split(",")[1]);
      };

      reader.onerror = () => {
        reject(new Error("Não foi possível ler a imagem."));
      };

      reader.readAsDataURL(file);
    });

    message.textContent = "Enviando imagem ao GitHub...";

    const result = await apiRequest("/admin/imagem", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        id,
        imagem: imageBase64,
        tipo: "image/jpeg"
      })
    });

    message.textContent = result.mensagem;

    $("imageFile").value = "";

    const image = $("imagePreviewImg");
    const empty = $("imagePreviewEmpty");
    const status = $("imagePreviewStatus");

    image.hidden = true;
    empty.hidden = false;

    status.textContent = "Atualizando pré-visualização...";

    image.onload = () => {
      image.hidden = false;
      empty.hidden = true;
      status.textContent = "Imagem enviada e vinculada ao produto com sucesso.";
    };

    image.onerror = () => {
      image.hidden = true;
      empty.hidden = false;
      status.textContent = "Imagem enviada. Atualize a página para conferir a fotografia.";
    };

    image.src = `imagens/${encodeURIComponent(id)}.jpeg?v=${Date.now()}`;

  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}


async function deleteImage() {
  const id = $("id").value.trim();
  const message = $("imageDeleteMessage");
  const button = $("deleteImageButton");

  try {
    if (!id) {
      throw new Error("Informe o ID da imagem.");
    }

    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) {
      throw new Error("O ID contém caracteres inválidos.");
    }

    const confirmed = confirm(
      `Tem certeza de que deseja excluir a imagem vinculada ao ID ${id}?\n\nEssa operação não poderá ser desfeita pelo painel.`
    );

    if (!confirmed) {
      return;
    }

    button.disabled = true;
    message.textContent = "Excluindo imagem do GitHub...";

    const result = await apiRequest("/admin/imagem", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ id })
    });

    message.textContent = result.mensagem;

    const image = $("imagePreviewImg");
    const empty = $("imagePreviewEmpty");
    const status = $("imagePreviewStatus");

    image.onload = null;
    image.onerror = null;
    image.removeAttribute("src");
    image.hidden = true;

    empty.hidden = false;
    status.textContent = "Nenhuma imagem cadastrada para este ID.";

  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function loadProducts() {
  setMessage($("pageMessage"), "Atualizando catálogo...");
  try {
    const data = await apiRequest("/admin/produtos");
    if (!Array.isArray(data.produtos) || !data.sha) {
      throw new Error("A API não retornou a lista de produtos e o SHA do arquivo.");
    }
    products = data.produtos;
    fileSha = data.sha;
    renderProducts();
    setMessage($("pageMessage"), "Catálogo carregado. Nenhuma alteração foi feita na loja.", true);
  } catch (error) {
    setMessage($("pageMessage"), error.message);
    if (/sessão|token|autoriz/i.test(error.message)) logout();
  }
}

function renderProducts() {
  const visible = products.filter(p => p.visivel === true).length;
  $("totalCount").textContent = products.length;
  $("visibleCount").textContent = visible;
  $("hiddenCount").textContent = products.length - visible;

  const categories = [...new Set(products.map(p => String(p.categoria || "").trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "pt-BR"));
  const categorySelect = $("categoryFilter");
  const selectedCategory = categorySelect.value;
  categorySelect.innerHTML = '<option value="all">Todas</option>';
  categories.forEach(category => {
    const option = document.createElement("option");
    option.value = category; option.textContent = category;
    categorySelect.appendChild(option);
  });
  categorySelect.value = categories.includes(selectedCategory) ? selectedCategory : "all";

  const query = $("searchInput").value.trim().toLocaleLowerCase("pt-BR");
  const visibility = $("visibilityFilter").value;
  const category = categorySelect.value;
  const filtered = products
    .map((product, index) => ({ product, index }))
    .filter(({ product: p }) => {
      const text = [p.codigo, p.titulo, p.categoria, p.id].join(" ").toLocaleLowerCase("pt-BR");
      const matchesText = !query || text.includes(query);
      const matchesVisibility = visibility === "all" ||
        (visibility === "visible" && p.visivel === true) ||
        (visibility === "hidden" && p.visivel !== true);
      const matchesCategory = category === "all" || String(p.categoria || "") === category;
      return matchesText && matchesVisibility && matchesCategory;
    })
    .sort((a, b) => (Number(a.product.ordem) || 0) - (Number(b.product.ordem) || 0));

  const tbody = $("productTableBody");
  tbody.replaceChildren();
  if (!filtered.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 8; td.className = "empty-state"; td.textContent = "Nenhum produto encontrado.";
    tr.appendChild(td); tbody.appendChild(tr);
  } else {
    filtered.forEach(({ product: p }) => {
      const tr = document.createElement("tr");
      const values = [
        p.ordem ?? "",
        p.codigo ?? "",
        p.titulo ?? "",
        p.categoria ?? "",
        [p.tipoMedida, p.medida].filter(Boolean).join(": "),
        formatPrice(p.preco)
      ];
      values.forEach((value, i) => {
        const td = document.createElement("td");
        td.textContent = value;
        if (i === 2) {
          td.className = "product-title";
          if (p.personalizacao) {
            const sub = document.createElement("span");
            sub.className = "subline"; sub.textContent = p.personalizacao;
            td.appendChild(sub);
          }
        }
        tr.appendChild(td);
      });

      const visibilityCell = document.createElement("td");
      const pill = document.createElement("span");
      const isVisible = p.visivel === true;
      pill.className = `pill ${isVisible ? "pill-visible" : "pill-hidden"}`;
      pill.textContent = isVisible ? "Visível" : "Oculto";
      visibilityCell.appendChild(pill); tr.appendChild(visibilityCell);

      const actionsCell = document.createElement("td");
      const actions = document.createElement("div"); actions.className = "row-actions";
      const edit = document.createElement("button");
      edit.type = "button"; edit.className = "small-button"; edit.textContent = "Editar";
      edit.addEventListener("click", () => openEdit(p.codigo));
      const remove = document.createElement("button");
      remove.type = "button"; remove.className = "small-button"; remove.textContent = "Excluir";
      remove.addEventListener("click", () => askDelete(p.codigo));
      actions.append(edit, remove); actionsCell.appendChild(actions); tr.appendChild(actionsCell);
      tbody.appendChild(tr);
    });
  }
  $("resultCount").textContent = `${filtered.length} de ${products.length} produtos`;
}

function formatPrice(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  return number.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}


function updateImagePreview() {
  const id = $("id").value.trim();
  const image = $("imagePreviewImg");
  const empty = $("imagePreviewEmpty");
  const status = $("imagePreviewStatus");

  image.hidden = true;
  image.removeAttribute("src");

  if (!id) {
    empty.hidden = false;
    status.textContent =
      "Informe o ID do produto para procurar a imagem correspondente.";
    return;
  }

  empty.hidden = false;
  status.textContent = `Procurando imagens/${id}.jpeg ...`;

  image.onload = () => {
    image.hidden = false;
    empty.hidden = true;
    status.textContent =
      "Imagem encontrada. Esta é a fotografia vinculada a este ID.";
  };

  image.onerror = () => {
    image.hidden = true;
    empty.hidden = false;
    status.textContent =
      `Imagem não encontrada em imagens/${id}.jpeg. Confira o ID e o nome do arquivo.`;
  };

  image.src = `imagens/${encodeURIComponent(id)}.jpeg`;
}


function openNew() {
  editingOriginalCode = null;
  $("productForm").reset();
  $("originalCode").value = "";
  $("dialogTitle").textContent = "Novo produto";
  $("visivel").checked = true;
  $("ordem").value = String(products.length + 1);
  setMessage($("formMessage"));

  updateImagePreview();

  productDialog.showModal();
}


function openEdit(code) {
  const p = products.find(item => String(item.codigo) === String(code));
  if (!p) return;

  editingOriginalCode = p.codigo;
  $("productForm").reset();
  $("originalCode").value = p.codigo ?? "";
  $("codigo").value = p.codigo ?? "";
  $("id").value = p.id ?? "";
  $("titulo").value = p.titulo ?? "";
  $("categoria").value = p.categoria ?? "";
  $("preco").value = p.preco ?? "";
  $("tipoMedida").value = p.tipoMedida ?? "";
  $("medida").value = p.medida ?? "";
  $("personalizacao").value = p.personalizacao ?? "";
  $("ordem").value = p.ordem ?? 0;
  $("visivel").checked = p.visivel === true;
  $("dialogTitle").textContent = `Editar ${p.codigo}`;
  setMessage($("formMessage"));

  updateImagePreview();

  productDialog.showModal();
}

function readProductForm() {
  return {
    id: $("id").value.trim(),
    codigo: $("codigo").value.trim(),
    titulo: $("titulo").value.trim(),
    tipoMedida: $("tipoMedida").value.trim(),
    medida: $("medida").value.trim(),
    personalizacao: $("personalizacao").value.trim(),
    preco: Number($("preco").value),
    categoria: $("categoria").value.trim(),
    ordem: Number($("ordem").value || 0),
    visivel: $("visivel").checked
  };
}

async function saveProduct(event) {
  event.preventDefault();
  const product = readProductForm();
  if (!product.codigo || !product.id || !product.titulo || !Number.isFinite(product.preco) || product.preco < 0) {
    setMessage($("formMessage"), "Confira os campos obrigatórios e o preço.");
    return;
  }
  const duplicate = products.some(p =>
    String(p.codigo).toLowerCase() === product.codigo.toLowerCase() &&
    String(p.codigo) !== String(editingOriginalCode)
  );
  if (duplicate) {
    setMessage($("formMessage"), "Já existe um produto com esse código comercial.");
    return;
  }

  const next = [...products];
  if (editingOriginalCode === null) next.push(product);
  else {
    const index = next.findIndex(p => String(p.codigo) === String(editingOriginalCode));
    if (index < 0) { setMessage($("formMessage"), "Produto não encontrado. Atualize a lista."); return; }
    next[index] = product;
  }

  const saved = await persistProducts(next, "Salvando produto...");
  if (saved && productDialog.open) productDialog.close();
}

async function askDelete(code) {
  const p = products.find(item => String(item.codigo) === String(code));
  if (!p) return;
  pendingDeleteCode = code;
  $("confirmText").textContent = `O produto "${p.titulo}" (${p.codigo}) será removido do catálogo. Essa operação não pode ser desfeita pelo painel.`;
  confirmDialog.showModal();
}

async function deleteProduct() {
  if (pendingDeleteCode === null) return;
  const next = products.filter(p => String(p.codigo) !== String(pendingDeleteCode));
  pendingDeleteCode = null;
  confirmDialog.close();
  await persistProducts(next, "Excluindo produto...");
}

async function persistProducts(nextProducts, progressMessage) {
  const validation = validateLocally(nextProducts);
  if (validation) { setMessage($("pageMessage"), validation); return false; }
  setMessage($("pageMessage"), progressMessage);
  try {
    await apiRequest("/admin/produtos", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ produtos: nextProducts, sha: fileSha })
    });
    await loadProducts();
    setMessage($("pageMessage"), "Alterações gravadas no GitHub com sucesso.", true);
    return true;
  } catch (error) {
    setMessage($("pageMessage"), error.message);
    if (/sha|conflict|422/i.test(error.message)) {
      setMessage($("pageMessage"), "O arquivo no GitHub pode ter sido alterado por outra pessoa. Atualize o catálogo antes de tentar novamente.");
    }
    return false;
  }
}

function validateLocally(list) {
  const codes = new Set();
  for (const p of list) {
    const code = String(p.codigo || "").trim();
    if (!code || !p.id || !p.titulo) return "Todo produto precisa ter código, ID e título.";
    if (codes.has(code)) return `Código comercial duplicado: ${code}`;
    codes.add(code);
  }
  return null;
}

function logout() {
  sessionToken = "";
  products = [];
  fileSha = "";
  loginPanel.classList.remove("hidden");
  adminPanel.classList.add("hidden");
  setConnection(false);
  $("passwordInput").value = "";
}

$("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage($("loginMessage"), "Verificando acesso...");
  try {
    const response = await fetch(`${API_BASE}/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: $("passwordInput").value })
    });
    const data = await response.json();
    if (!response.ok || !data.token) throw new Error(data.erro || "Não foi possível entrar.");
    sessionToken = data.token;
    loginPanel.classList.add("hidden");
    adminPanel.classList.remove("hidden");
    setConnection(true);
    await loadProducts();
  } catch (error) {
    setMessage($("loginMessage"), error.message);
  }
});

$("logoutButton").addEventListener("click", logout);
$("newProductButton").addEventListener("click", openNew);
$("productForm").addEventListener("submit", saveProduct);
$("closeDialogButton").addEventListener("click", () => productDialog.close());
$("cancelDialogButton").addEventListener("click", () => productDialog.close());
$("confirmDeleteButton").addEventListener("click", (event) => {
  event.preventDefault();
  deleteProduct();
});
$("reloadButton").addEventListener("click", loadProducts);
$("searchInput").addEventListener("input", renderProducts);
$("visibilityFilter").addEventListener("change", renderProducts);
$("categoryFilter").addEventListener("change", renderProducts);
$("id").addEventListener("input", updateImagePreview);
$("uploadImageButton").addEventListener("click", uploadImage);
$("deleteImageButton").addEventListener("click", deleteImage);
