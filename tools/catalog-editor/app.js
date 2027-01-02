"use strict";

const CATALOG_DEFINITIONS = [
    { id: "tortas-doces", file: "catalogo-tortas-doces.json", title: "Tortas doces", icon: "✿", previewPath: "/tortasDoces" },
    { id: "tortas-salgadas", file: "catalogo-tortas-salgadas.json", title: "Tortas salgadas", icon: "◒", previewPath: "/tortasSalgadas" },
    { id: "kit-festa", file: "catalogo-kit-festa.json", title: "Bolos, salgados e doces", icon: "✦", previewPath: "/kitFesta" },
    { id: "panificacao", file: "catalogo-panificacao.json", title: "Panificação", icon: "♨", previewPath: "/panificacao" },
    { id: "bolo-semana", file: "catalogo-bolo-semana.json", title: "Bolo da semana", icon: "◉", previewPath: "/boloDaSemana" },
    { id: "promocao-semana", file: "catalogo-promocao-semana.json", title: "Promoção da semana", icon: "％", previewPath: "/promocaoDaSemana" }
];

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"]);
const OPTIONAL_PRODUCT_FIELDS = ["imageAlt", "description", "price", "previousPrice", "details", "notes", "variants"];
const OPTIONAL_NOTICE_FIELDS = ["imageAlt", "description"];
const SERVER_MODE = new URLSearchParams(window.location.search).get("server") === "1";
const state = {
    rootHandle: null,
    serverMode: SERVER_MODE,
    serverConnected: false,
    serverToken: null,
    catalogs: new Map(),
    catalogOptions: [],
    images: [],
    currentCatalogId: null,
    currentSectionIndex: 0,
    currentProductId: null,
    draft: null,
    addingProduct: false,
    noticeDraft: null,
    pageNoteDraft: null,
    dirty: false,
    productOrderDraft: null,
    draggingProduct: null,
    keyboardProductDrag: null,
    dragScrollFrame: 0,
    manualTheme: false,
    saving: false,
    objectUrls: new Map(),
    toastTimer: null
};

const elements = {
    chooseFolder: document.querySelector("#choose-folder"),
    chooseFolderEmpty: document.querySelector("#choose-folder-empty"),
    previewSite: document.querySelector("#preview-site"),
    serverAccess: document.querySelector("#server-access"),
    serverAccessCode: document.querySelector("#server-access-code"),
    saveCatalog: document.querySelector("#save-catalog"),
    themeToggle: document.querySelector("#theme-toggle"),
    themeColor: document.querySelector("#theme-color"),
    connectionStatus: document.querySelector("#connection-status"),
    catalogNavigation: document.querySelector("#catalog-navigation"),
    catalogPanel: document.querySelector("#catalog-panel"),
    currentPageKicker: document.querySelector("#current-page-kicker"),
    currentPageTitle: document.querySelector("#current-page-title"),
    currentPageDescription: document.querySelector("#current-page-description"),
    sectionControl: document.querySelector("#section-control"),
    sectionSelect: document.querySelector("#section-select"),
    noticeBanner: document.querySelector("#notice-banner"),
    pageNotePanel: document.querySelector("#page-note-panel"),
    catalogLayout: document.querySelector("#catalog-layout"),
    productCount: document.querySelector("#product-count"),
    addProduct: document.querySelector("#add-product"),
    productSearch: document.querySelector("#product-search"),
    productList: document.querySelector("#product-list"),
    productReorderStatus: document.querySelector("#product-reorder-status"),
    editorPanel: document.querySelector("#editor-panel"),
    noticeEditor: document.querySelector("#notice-editor"),
    emptyState: document.querySelector("#empty-state"),
    messageToast: document.querySelector("#message-toast"),
    imageDialog: document.querySelector("#image-dialog"),
    closeImageDialog: document.querySelector("#close-image-dialog"),
    imageSearch: document.querySelector("#image-search"),
    imageLibrary: document.querySelector("#image-library"),
    imageLibraryCount: document.querySelector("#image-library-count"),
    uploadImage: document.querySelector("#upload-image")
};

function clone(value) {
    return structuredClone(value);
}

function escapeHtml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

function showMessage(message, kind = "success") {
    window.clearTimeout(state.toastTimer);
    elements.messageToast.textContent = message;
    elements.messageToast.dataset.kind = kind;
    elements.messageToast.dataset.visible = "true";
    state.toastTimer = window.setTimeout(() => {
        elements.messageToast.dataset.visible = "false";
    }, 4800);
}

function setConnectionStatus(message, status = "") {
    elements.connectionStatus.textContent = message;
    elements.connectionStatus.dataset.state = status;
}

function hasRepositoryAccess() {
    return state.serverMode ? state.serverConnected : Boolean(state.rootHandle);
}

function updatePreviewButton() {
    const connected = state.serverMode && state.serverConnected;
    const currentCatalog = state.catalogOptions.find((option) => option.id === state.currentCatalogId);
    const disabled = !connected || state.dirty || state.saving;
    elements.previewSite.hidden = !connected;
    elements.previewSite.href = currentCatalog?.previewPath || "/?preview=site";
    elements.previewSite.setAttribute("aria-disabled", String(disabled));
    elements.previewSite.tabIndex = disabled ? -1 : 0;
    elements.previewSite.title = state.dirty
        ? "Salve as alterações antes de abrir a prévia."
        : "Abrir a página atual do site local em uma nova aba.";
}

async function serverRequest(path, options = {}) {
    if (!state.serverToken) {
        throw new Error("Conecte-se ao servidor local antes de editar.");
    }

    const headers = new Headers(options.headers || {});
    headers.set("Authorization", `Bearer ${state.serverToken}`);
    const response = await fetch(path, { ...options, headers, cache: "no-store" });
    if (response.status === 401) {
        state.serverToken = null;
        state.serverConnected = false;
        elements.chooseFolder.textContent = "Reconectar";
        setConnectionStatus("Reconecte-se ao computador", "error");
        updateSaveControls();
        throw new Error("Código de acesso inválido ou servidor reiniciado. Conecte-se novamente.");
    }
    if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || `O servidor respondeu com HTTP ${response.status}.`);
    }
    return response;
}

function applyTheme(theme) {
    const isDark = theme === "dark";
    document.documentElement.dataset.theme = theme;
    elements.themeToggle.dataset.theme = theme;
    elements.themeToggle.setAttribute("aria-pressed", String(isDark));
    const label = `Ativar tema ${isDark ? "claro" : "escuro"}`;
    elements.themeToggle.setAttribute("aria-label", label);
    elements.themeToggle.title = label;
    elements.themeColor.content = isDark ? "#191613" : "#f4e7d5";
}

function initializeTheme() {
    const preference = window.matchMedia("(prefers-color-scheme: dark)");
    const synchronize = () => {
        if (!state.manualTheme) {
            applyTheme(preference.matches ? "dark" : "light");
        }
    };
    synchronize();
    if (preference.addEventListener) {
        preference.addEventListener("change", synchronize);
    } else {
        preference.addListener(synchronize);
    }
}

function toggleTheme() {
    state.manualTheme = true;
    applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
}

function supportsLocalEditing() {
    return typeof window.showDirectoryPicker === "function";
}

function catalogMeta(catalogId = state.currentCatalogId) {
    return state.catalogOptions.find((item) => item.id === catalogId);
}

function currentCatalog() {
    return state.catalogs.get(state.currentCatalogId);
}

function currentSection() {
    return currentCatalog()?.sections?.[state.currentSectionIndex];
}

function slugify(text) {
    return text
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || "novo-produto";
}

function listFromTextarea(value) {
    return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function textareaFromList(value) {
    return Array.isArray(value) ? value.join("\n") : "";
}

function setOptionalField(target, field, value) {
    if (value === undefined || value === null || value === "") {
        delete target[field];
    } else {
        target[field] = value;
    }
}

function setOptionalList(target, field, value) {
    const items = listFromTextarea(value);
    if (items.length > 0) {
        target[field] = items;
    } else {
        delete target[field];
    }
}

function getProductById(catalog, productId) {
    for (let sectionIndex = 0; sectionIndex < (catalog.sections || []).length; sectionIndex += 1) {
        const productIndex = catalog.sections[sectionIndex].products.findIndex((product) => product.id === productId);
        if (productIndex !== -1) {
            return { product: catalog.sections[sectionIndex].products[productIndex], sectionIndex, productIndex };
        }
    }
    return null;
}

function imageRelativePath(imagePath) {
    if (typeof imagePath !== "string" || !imagePath.startsWith("/assets/images/")) {
        return null;
    }
    const relative = imagePath.slice("/assets/images/".length).split("/");
    if (relative.length === 0 || relative.some((part) => !part || part === "." || part === ".." || part.includes("\\"))) {
        return null;
    }
    return relative;
}

async function getImageHandle(imagePath) {
    const segments = imageRelativePath(imagePath);
    if (!segments) {
        throw new Error("Escolha uma imagem da pasta assets/images ou envie uma nova foto.");
    }
    let directory = await state.rootHandle.getDirectoryHandle("assets");
    directory = await directory.getDirectoryHandle("images");
    for (const segment of segments.slice(0, -1)) {
        directory = await directory.getDirectoryHandle(segment);
    }
    return directory.getFileHandle(segments[segments.length - 1]);
}

function isImageReferenced(imagePath) {
    for (const catalog of state.catalogs.values()) {
        if (catalog.notice?.image === imagePath) {
            return true;
        }
        for (const section of catalog.sections || []) {
            if (section.products.some((product) => product.image === imagePath)) {
                return true;
            }
        }
    }
    return false;
}

async function isImageReferencedInSiteFiles(imagePath) {
    const imageName = imagePath.split("/").pop().toLocaleLowerCase("pt-BR");
    const rootFiles = [await state.rootHandle.getFileHandle("index.html")];
    for (const fileHandle of rootFiles) {
        const source = await (await fileHandle.getFile()).text();
        if (source.toLocaleLowerCase("pt-BR").includes(imageName)) {
            return true;
        }
    }

    const assets = await state.rootHandle.getDirectoryHandle("assets");
    const directories = [
        await state.rootHandle.getDirectoryHandle("pages"),
        await assets.getDirectoryHandle("css"),
        await assets.getDirectoryHandle("js")
    ];
    for (const directory of directories) {
        if (await directoryReferencesImage(directory, imageName)) {
            return true;
        }
    }
    return false;
}

async function directoryReferencesImage(directory, imageName) {
    for await (const [, entry] of directory.entries()) {
        if (entry.kind === "directory") {
            if (await directoryReferencesImage(entry, imageName)) {
                return true;
            }
            continue;
        }
        if (!/\.(?:html|css|js)$/i.test(entry.name)) {
            continue;
        }
        const source = await (await entry.getFile()).text();
        if (source.toLocaleLowerCase("pt-BR").includes(imageName)) {
            return true;
        }
    }
    return false;
}

async function removeUnusedProductImage(imagePath) {
    if (state.serverMode) {
        const response = await serverRequest(`/api/image?path=${encodeURIComponent(imagePath)}`, { method: "DELETE" });
        const result = await response.json();
        if (result.status === "deleted") {
            const objectUrl = state.objectUrls.get(imagePath);
            if (objectUrl) {
                URL.revokeObjectURL(objectUrl);
                state.objectUrls.delete(imagePath);
            }
            state.images = state.images.filter((image) => image.path !== imagePath);
        }
        return result.status;
    }
    if (isImageReferenced(imagePath) || await isImageReferencedInSiteFiles(imagePath)) {
        return "shared";
    }
    const segments = imageRelativePath(imagePath);
    if (!segments || segments[0] !== "Fotos") {
        return "outside-product-folder";
    }

    let directory = await state.rootHandle.getDirectoryHandle("assets");
    directory = await directory.getDirectoryHandle("images");
    for (const segment of segments.slice(0, -1)) {
        directory = await directory.getDirectoryHandle(segment);
    }
    await directory.removeEntry(segments[segments.length - 1]);

    const objectUrl = state.objectUrls.get(imagePath);
    if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        state.objectUrls.delete(imagePath);
    }
    state.images = state.images.filter((image) => image.path !== imagePath);
    return "deleted";
}

async function imageObjectUrl(imagePath) {
    if (!imagePath) {
        return null;
    }
    if (state.objectUrls.has(imagePath)) {
        return state.objectUrls.get(imagePath);
    }
    let file;
    if (state.serverMode) {
        const response = await serverRequest(`/api/image?path=${encodeURIComponent(imagePath)}`);
        file = await response.blob();
    } else {
        const handle = await getImageHandle(imagePath);
        file = await handle.getFile();
    }
    const objectUrl = URL.createObjectURL(file);
    state.objectUrls.set(imagePath, objectUrl);
    return objectUrl;
}

function releaseObjectUrls() {
    for (const url of state.objectUrls.values()) {
        URL.revokeObjectURL(url);
    }
    state.objectUrls.clear();
}

async function collectImages(directory, prefix = "") {
    const images = [];
    for await (const [name, handle] of directory.entries()) {
        if (handle.kind === "directory") {
            images.push(...await collectImages(handle, prefix ? `${prefix}/${name}` : name));
            continue;
        }
        const extension = name.slice(name.lastIndexOf(".")).toLowerCase();
        if (IMAGE_EXTENSIONS.has(extension)) {
            const relativePath = prefix ? `${prefix}/${name}` : name;
            images.push({ path: `/assets/images/${relativePath}`, name, relativePath, handle });
        }
    }
    return images;
}

async function chooseRepositoryFolder() {
    if (state.serverMode) {
        if (state.serverConnected) {
            showMessage("O editor já está conectado ao computador.");
            return;
        }
        if (state.catalogOptions.length > 0) {
            if (!await confirmDiscardIfDirty()) {
                return;
            }
            elements.catalogLayout.hidden = true;
            elements.pageNotePanel.hidden = true;
            elements.noticeEditor.hidden = true;
            elements.emptyState.hidden = false;
        }
        elements.serverAccessCode.focus();
        elements.serverAccessCode.scrollIntoView({ block: "center", behavior: "smooth" });
        return;
    }
    if (!supportsLocalEditing()) {
        showMessage("Abra esta interface em uma versão recente do Google Chrome ou Microsoft Edge.", "error");
        return;
    }

    try {
        const root = await window.showDirectoryPicker({ mode: "readwrite" });
        await root.getFileHandle("index.html");
        const dataDirectory = await root.getDirectoryHandle("data");
        await root.getDirectoryHandle("assets");
        const [{ catalogs, options }, images] = await Promise.all([
            readCatalogsFrom(dataDirectory),
            collectRepositoryImages(root)
        ]);

        state.rootHandle = root;
        state.catalogs = catalogs;
        state.catalogOptions = options;
        state.images = images.sort((a, b) => a.relativePath.localeCompare(b.relativePath, "pt-BR", { sensitivity: "base" }));
        state.currentCatalogId = options[0].id;
        state.currentSectionIndex = 0;
        state.currentProductId = null;
        state.draft = null;
        state.noticeDraft = null;
        state.pageNoteDraft = null;
        state.addingProduct = false;
        state.dirty = false;
        state.productOrderDraft = null;
        state.keyboardProductDrag = null;
        releaseObjectUrls();
        elements.emptyState.hidden = true;
        setConnectionStatus(`Pasta: ${root.name}`, "connected");
        renderNavigation();
        renderCurrentCatalog();
        showMessage(`Catálogos carregados da pasta “${root.name}”.`);
    } catch (error) {
        if (error.name === "AbortError") {
            return;
        }
        showMessage(`Não foi possível abrir a pasta do site: ${error.message}`, "error");
    }
}

async function connectToServer() {
    const token = elements.serverAccessCode.value.trim();
    if (!token) {
        elements.serverAccessCode.focus();
        return;
    }
    state.serverToken = token.trim();
    elements.serverAccessCode.value = "";
    try {
        const fileNames = await (await serverRequest("/api/catalogs")).json();
        const images = await (await serverRequest("/api/images")).json();
        const catalogs = new Map();
        const options = [];
        for (const fileName of fileNames) {
            const response = await serverRequest(`/api/catalog?file=${encodeURIComponent(fileName)}`);
            const catalog = JSON.parse(await response.text());
            validateCatalog(catalog, images);
            addCatalogEntry(catalogs, options, fileName, catalog);
        }
        if (options.length === 0) {
            throw new Error("Nenhum arquivo catalogo-*.json foi encontrado em data/.");
        }

        sortCatalogOptions(options);
        state.rootHandle = null;
        state.serverConnected = true;
        state.catalogs = catalogs;
        state.catalogOptions = options;
        state.images = images.sort((a, b) => a.relativePath.localeCompare(b.relativePath, "pt-BR", { sensitivity: "base" }));
        state.currentCatalogId = options[0].id;
        state.currentSectionIndex = 0;
        state.currentProductId = null;
        state.draft = null;
        state.noticeDraft = null;
        state.pageNoteDraft = null;
        state.addingProduct = false;
        state.dirty = false;
        state.productOrderDraft = null;
        state.keyboardProductDrag = null;
        releaseObjectUrls();
        elements.emptyState.hidden = true;
        elements.chooseFolder.textContent = "Conectado";
        setConnectionStatus("Conectado a este computador", "connected");
        renderNavigation();
        renderCurrentCatalog();
        showMessage("Catálogos carregados do computador que está executando o servidor.");
    } catch (error) {
        state.serverToken = null;
        state.serverConnected = false;
        showMessage(`Não foi possível conectar ao servidor local: ${error.message}`, "error");
        elements.serverAccessCode.focus();
    }
}

function addCatalogEntry(catalogs, options, fileName, catalog) {
    const stem = fileName.slice("catalogo-".length, -".json".length);
    const definition = CATALOG_DEFINITIONS.find((item) => item.file === fileName);
    const id = definition?.id || slugify(stem);
    if (catalogs.has(id)) {
        throw new Error(`Mais de um arquivo de catálogo corresponde ao ID “${id}”.`);
    }
    const title = definition?.title || stem.split(/[-_]+/).map((word) => (
        word.charAt(0).toLocaleUpperCase("pt-BR") + word.slice(1)
    )).join(" ");
    catalogs.set(id, catalog);
    options.push({
        id,
        file: fileName,
        title,
        icon: definition?.icon || "✦",
        previewPath: definition?.previewPath || "/?preview=site"
    });
}

function sortCatalogOptions(options) {
    const knownOrder = new Map(CATALOG_DEFINITIONS.map((item, index) => [item.file, index]));
    options.sort((a, b) => {
        const orderA = knownOrder.get(a.file) ?? Number.MAX_SAFE_INTEGER;
        const orderB = knownOrder.get(b.file) ?? Number.MAX_SAFE_INTEGER;
        return orderA - orderB || a.title.localeCompare(b.title, "pt-BR", { sensitivity: "base" });
    });
}

async function readCatalogsFrom(dataDirectory) {
    const catalogs = new Map();
    const options = [];

    for await (const [fileName, fileHandle] of dataDirectory.entries()) {
        if (fileHandle.kind !== "file" || !/^catalogo-.+\.json$/i.test(fileName)) {
            continue;
        }
        const file = await fileHandle.getFile();
        const catalog = JSON.parse(await file.text());
        addCatalogEntry(catalogs, options, fileName, catalog);
    }

    if (options.length === 0) {
        throw new Error("Nenhum arquivo catalogo-*.json foi encontrado em data/.");
    }

    sortCatalogOptions(options);

    return { catalogs, options };
}

async function collectRepositoryImages(root) {
    const assets = await root.getDirectoryHandle("assets");
    const images = await assets.getDirectoryHandle("images");
    return collectImages(images);
}

function renderNavigation() {
    elements.catalogNavigation.replaceChildren();
    for (const meta of state.catalogOptions) {
        const catalog = state.catalogs.get(meta.id);
        const products = (catalog?.sections || []).reduce((count, section) => count + section.products.length, 0);
        const selected = meta.id === state.currentCatalogId;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "catalog-link";
        button.id = `catalog-tab-${meta.id}`;
        button.setAttribute("role", "tab");
        button.setAttribute("aria-selected", String(selected));
        button.setAttribute("aria-controls", "catalog-panel");
        button.tabIndex = selected ? 0 : -1;
        button.innerHTML = `<span><span class="catalog-icon" aria-hidden="true">${meta.icon}</span>${escapeHtml(meta.title)}</span><span class="catalog-count">${products || "—"}</span>`;
        button.addEventListener("click", () => changeCatalog(meta.id));
        button.addEventListener("focus", () => {
            for (const tab of elements.catalogNavigation.querySelectorAll('[role="tab"]')) {
                tab.tabIndex = tab === button ? 0 : -1;
            }
        });
        button.addEventListener("keydown", (event) => {
            const tabs = Array.from(elements.catalogNavigation.querySelectorAll('[role="tab"]'));
            const index = tabs.indexOf(button);
            let targetIndex;
            if (event.key === "ArrowRight") {
                targetIndex = (index + 1) % tabs.length;
            } else if (event.key === "ArrowLeft") {
                targetIndex = (index - 1 + tabs.length) % tabs.length;
            } else if (event.key === "Home") {
                targetIndex = 0;
            } else if (event.key === "End") {
                targetIndex = tabs.length - 1;
            } else {
                return;
            }
            event.preventDefault();
            tabs[targetIndex].focus();
        });
        elements.catalogNavigation.append(button);
    }
    if (state.currentCatalogId) {
        elements.catalogPanel.setAttribute("aria-labelledby", `catalog-tab-${state.currentCatalogId}`);
    } else {
        elements.catalogPanel.removeAttribute("aria-labelledby");
    }
    updatePreviewButton();
}

async function changeCatalog(catalogId) {
    if (catalogId === state.currentCatalogId || !await confirmDiscardIfDirty()) {
        return;
    }
    state.currentCatalogId = catalogId;
    state.currentSectionIndex = 0;
    state.currentProductId = null;
    state.draft = null;
    state.noticeDraft = null;
    state.pageNoteDraft = null;
    state.addingProduct = false;
    state.dirty = false;
    elements.productSearch.value = "";
    renderNavigation();
    renderCurrentCatalog();
}

async function confirmDiscardIfDirty() {
    if (!state.dirty) {
        state.keyboardProductDrag = null;
        return true;
    }
    const discard = window.confirm("Há alterações ainda não salvas. Deseja descartá-las?");
    if (!discard) {
        return false;
    }
    state.dirty = false;
    state.draft = null;
    state.noticeDraft = null;
    state.pageNoteDraft = null;
    state.addingProduct = false;
    state.productOrderDraft = null;
    state.keyboardProductDrag = null;
    return true;
}

function setDirty(dirty = true) {
    state.dirty = dirty;
    updateSaveControls();
    updateUnsavedLabel();
}

function updateSaveControls() {
    elements.saveCatalog.disabled = state.saving || !hasRepositoryAccess() || !state.dirty;
    updatePreviewButton();
    const submitButton = elements.editorPanel.querySelector("#product-form button[type='submit'], #notice-form button[type='submit']");
    if (submitButton) {
        submitButton.disabled = state.saving;
    }
    const deleteButton = elements.editorPanel.querySelector("#delete-product");
    if (deleteButton) {
        deleteButton.disabled = state.saving;
    }
    elements.productList.querySelectorAll(".product-drag-handle").forEach((handle) => {
        handle.disabled = state.saving || handle.dataset.orderDisabled === "true";
    });
}

function updateUnsavedLabel() {
    const label = elements.editorPanel.querySelector(".unsaved-label");
    if (label) {
        label.textContent = state.dirty ? "Alterações não salvas" : "Tudo salvo";
    }
}

function renderCurrentCatalog() {
    if (!hasRepositoryAccess()) {
        return;
    }

    const meta = catalogMeta();
    const catalog = currentCatalog();
    elements.currentPageKicker.textContent = "CATÁLOGO";
    elements.currentPageTitle.textContent = meta.title;
    elements.currentPageDescription.textContent = "Edite produtos, informações e imagens desta página.";
    elements.noticeBanner.hidden = true;
    elements.pageNotePanel.hidden = true;
    elements.catalogLayout.hidden = true;
    elements.noticeEditor.hidden = true;
    elements.sectionControl.hidden = true;

    if (catalog.pageNote) {
        renderPageNote(catalog.pageNote);
    }
    if (catalog.notice) {
        elements.currentPageDescription.textContent = "Edite o aviso exibido nesta página.";
        elements.catalogLayout.hidden = true;
        renderNoticeEditor(catalog.notice);
        return;
    }

    elements.catalogLayout.hidden = false;
    if ((catalog.sections || []).length > 1) {
        renderSectionSelect(catalog.sections);
    }

    if (!state.currentProductId && (currentSection()?.products.length || 0) > 0) {
        state.currentProductId = currentSection().products[0].id;
    }
    const match = state.currentProductId ? getProductById(catalog, state.currentProductId) : null;
    if (match && !state.draft) {
        state.currentSectionIndex = match.sectionIndex;
        state.draft = clone(match.product);
        renderSectionSelect(catalog.sections);
    }

    renderProductList();
    if (state.draft) {
        renderProductEditor();
    } else {
        elements.editorPanel.innerHTML = `<div class="empty-state"><div class="empty-illustration" aria-hidden="true">＋</div><h3>Adicione o primeiro produto</h3><p>Crie um produto nesta seção para começar a montar o cardápio.</p></div>`;
    }
    updateSaveControls();
}

function renderSectionSelect(sections) {
    if (!sections || sections.length < 2) {
        elements.sectionControl.hidden = true;
        return;
    }
    elements.sectionControl.hidden = false;
    elements.sectionSelect.replaceChildren();
    sections.forEach((section, index) => {
        const option = document.createElement("option");
        option.value = String(index);
        option.textContent = section.title || `Seção ${index + 1}`;
        option.selected = index === state.currentSectionIndex;
        elements.sectionSelect.append(option);
    });
}

function currentProductsInDraftOrder() {
    const section = currentSection();
    if (!section) {
        return [];
    }
    if (!state.productOrderDraft || state.productOrderDraft.sectionIndex !== state.currentSectionIndex) {
        return section.products;
    }
    const productsById = new Map(section.products.map((product) => [product.id, product]));
    const orderedIds = new Set(state.productOrderDraft.ids);
    return [
        ...state.productOrderDraft.ids.map((id) => productsById.get(id)).filter(Boolean),
        ...section.products.filter((product) => !orderedIds.has(product.id))
    ];
}

function moveProduct(productId, offset) {
    if (state.saving || elements.productSearch.value.trim()) {
        return;
    }
    const section = currentSection();
    if (!section) {
        return;
    }
    const ids = state.productOrderDraft?.sectionIndex === state.currentSectionIndex
        ? [...state.productOrderDraft.ids]
        : section.products.map((product) => product.id);
    const currentIndex = ids.indexOf(productId);
    const nextIndex = currentIndex + offset;
    if (currentIndex < 0 || nextIndex < 0 || nextIndex >= ids.length) {
        return;
    }
    [ids[currentIndex], ids[nextIndex]] = [ids[nextIndex], ids[currentIndex]];
    state.productOrderDraft = { sectionIndex: state.currentSectionIndex, ids };
    setDirty();
    renderProductList();
    focusProductDragHandle(productId);
}

function focusProductDragHandle(productId) {
    const handle = [...elements.productList.querySelectorAll(".product-drag-handle")]
        .find((button) => button.dataset.productId === productId);
    handle?.focus();
}

function handleProductDragKeydown(event) {
    const productId = event.currentTarget.dataset.productId;
    const activeDrag = state.keyboardProductDrag;
    if (activeDrag) {
        if (event.key === "Escape") {
            event.preventDefault();
            cancelKeyboardProductDrag();
            return;
        }
        if (productId !== activeDrag.productId) {
            return;
        }
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            finishKeyboardProductDrag();
            return;
        }
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            const offset = event.key === "ArrowUp" ? -1 : 1;
            const before = currentProductsInDraftOrder().findIndex((product) => product.id === activeDrag.productId);
            moveProduct(activeDrag.productId, offset);
            const products = currentProductsInDraftOrder();
            const after = products.findIndex((product) => product.id === activeDrag.productId);
            if (before === after) {
                elements.productReorderStatus.textContent = after === 0
                    ? `${activeDrag.title} já está na primeira posição.`
                    : `${activeDrag.title} já está na última posição.`;
            } else {
                elements.productReorderStatus.textContent = `${activeDrag.title}, posição ${after + 1} de ${products.length}.`;
            }
        }
        return;
    }

    if (event.key !== "Enter" && event.key !== " ") {
        return;
    }
    event.preventDefault();
    const product = currentProductsInDraftOrder().find((item) => item.id === productId);
    if (!product || elements.productSearch.value.trim() || state.saving) {
        return;
    }
    state.keyboardProductDrag = {
        productId,
        title: product.title,
        originalOrderDraft: state.productOrderDraft
            ? { sectionIndex: state.productOrderDraft.sectionIndex, ids: [...state.productOrderDraft.ids] }
            : null,
        wasDirty: state.dirty
    };
    renderProductList();
    focusProductDragHandle(productId);
    elements.productReorderStatus.textContent = `${product.title} selecionado. Use as setas para mover; Enter ou Espaço para concluir; Esc para cancelar.`;
}

function finishKeyboardProductDrag() {
    const drag = state.keyboardProductDrag;
    if (!drag) {
        return;
    }
    state.keyboardProductDrag = null;
    const products = currentProductsInDraftOrder();
    renderProductList();
    focusProductDragHandle(drag.productId);
    elements.productReorderStatus.textContent = `${drag.title}, posição ${products.findIndex((product) => product.id === drag.productId) + 1} de ${products.length}. Reordenação concluída.`;
}

function cancelKeyboardProductDrag() {
    const drag = state.keyboardProductDrag;
    if (!drag) {
        return;
    }
    state.keyboardProductDrag = null;
    state.productOrderDraft = drag.originalOrderDraft;
    state.dirty = drag.wasDirty;
    renderProductList();
    updateSaveControls();
    updateUnsavedLabel();
    focusProductDragHandle(drag.productId);
    elements.productReorderStatus.textContent = `Reordenação de ${drag.title} cancelada.`;
}

function commitProductOrder(ids) {
    state.productOrderDraft = { sectionIndex: state.currentSectionIndex, ids };
    setDirty();
    renderProductList();
}

function startProductDrag(event) {
    if (
        event.button !== 0 ||
        event.isPrimary === false ||
        state.saving ||
        state.keyboardProductDrag ||
        elements.productSearch.value.trim() ||
        (currentSection()?.products.length || 0) < 2
    ) {
        return;
    }
    const row = event.currentTarget.closest(".product-row");
    if (!row) {
        return;
    }
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    state.draggingProduct = {
        productId: row.dataset.productId,
        pointerId: event.pointerId,
        row,
        startX: event.clientX,
        startY: event.clientY,
        clientY: event.clientY,
        started: false,
        insertIndex: null
    };
}

function updateProductDropTarget() {
    const drag = state.draggingProduct;
    if (!drag?.started) {
        return;
    }
    const targets = [...elements.productList.querySelectorAll(".product-row")]
        .filter((row) => row.dataset.productId !== drag.productId);
    elements.productList.querySelectorAll(".product-row").forEach((row) => {
        row.classList.remove("product-row--drop-before", "product-row--drop-after");
    });

    for (const [index, row] of targets.entries()) {
        const bounds = row.getBoundingClientRect();
        const midpoint = bounds.top + bounds.height / 2;
        if (drag.clientY < midpoint) {
            row.classList.add("product-row--drop-before");
            drag.insertIndex = index;
            return;
        }
        if (drag.clientY <= bounds.bottom) {
            row.classList.add("product-row--drop-after");
            drag.insertIndex = index + 1;
            return;
        }
    }
    const lastTarget = targets[targets.length - 1];
    if (lastTarget) {
        lastTarget.classList.add("product-row--drop-after");
    }
    drag.insertIndex = targets.length;
}

function autoScrollProductList() {
    state.dragScrollFrame = 0;
    const drag = state.draggingProduct;
    if (!drag?.started) {
        return;
    }
    const bounds = elements.productList.getBoundingClientRect();
    const edge = Math.min(48, bounds.height / 3);
    let distance = 0;
    if (drag.clientY < bounds.top + edge) {
        distance = -(bounds.top + edge - drag.clientY);
    } else if (drag.clientY > bounds.bottom - edge) {
        distance = drag.clientY - (bounds.bottom - edge);
    }
    if (!distance) {
        return;
    }
    const amount = Math.sign(distance) * Math.min(14, Math.max(2, Math.ceil(Math.abs(distance) / 3)));
    const previousScrollTop = elements.productList.scrollTop;
    elements.productList.scrollTop += amount;
    if (elements.productList.scrollTop === previousScrollTop) {
        return;
    }
    updateProductDropTarget();
    state.dragScrollFrame = requestAnimationFrame(autoScrollProductList);
}

function handleProductDragPointerMove(event) {
    const drag = state.draggingProduct;
    if (!drag || event.pointerId !== drag.pointerId) {
        return;
    }
    drag.clientY = event.clientY;
    if (!drag.started && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 7) {
        return;
    }
    if (!drag.started) {
        drag.started = true;
        drag.row.classList.add("product-row--dragging");
        elements.productList.classList.add("product-list--dragging");
    }
    event.preventDefault();
    updateProductDropTarget();
    if (!state.dragScrollFrame) {
        state.dragScrollFrame = requestAnimationFrame(autoScrollProductList);
    }
}

function clearProductDrag() {
    if (state.dragScrollFrame) {
        cancelAnimationFrame(state.dragScrollFrame);
        state.dragScrollFrame = 0;
    }
    state.draggingProduct = null;
    elements.productList.classList.remove("product-list--dragging");
    elements.productList.querySelectorAll(".product-row").forEach((row) => {
        row.classList.remove("product-row--dragging", "product-row--drop-before", "product-row--drop-after");
    });
}

function finishProductDrag(event, commit = true) {
    const drag = state.draggingProduct;
    if (!drag || event.pointerId !== drag.pointerId) {
        return;
    }
    let orderedIds = null;
    if (commit && drag.started && Number.isInteger(drag.insertIndex)) {
        const currentIds = currentProductsInDraftOrder().map((product) => product.id);
        const originalIds = [...currentIds];
        const oldIndex = currentIds.indexOf(drag.productId);
        if (oldIndex >= 0) {
            const [productId] = currentIds.splice(oldIndex, 1);
            currentIds.splice(Math.min(drag.insertIndex, currentIds.length), 0, productId);
            if (currentIds.some((id, index) => id !== originalIds[index])) {
                orderedIds = currentIds;
            }
        }
    }
    const productId = drag.productId;
    clearProductDrag();
    if (orderedIds) {
        commitProductOrder(orderedIds);
        focusProductDragHandle(productId);
    }
}

function cancelProductDrag() {
    clearProductDrag();
}

function renderPageNote(pageNote) {
    elements.pageNotePanel.hidden = false;
    elements.pageNotePanel.innerHTML = `
        <h3>Informação complementar da página</h3>
        <div class="field"><label for="page-note-title">Título</label><input id="page-note-title" type="text" value="${escapeHtml(pageNote.title)}"></div>
        <div class="field"><label for="page-note-description">Descrição</label><input id="page-note-description" type="text" value="${escapeHtml(pageNote.description)}"></div>
    `;
    elements.pageNotePanel.querySelectorAll("input").forEach((input) => {
        input.addEventListener("input", () => {
            state.pageNoteDraft = {
                title: elements.pageNotePanel.querySelector("#page-note-title").value,
                description: elements.pageNotePanel.querySelector("#page-note-description").value
            };
            setDirty();
        });
    });
}

function renderProductList() {
    const products = currentProductsInDraftOrder();
    const query = elements.productSearch.value.trim().toLocaleLowerCase("pt-BR");
    const filtered = products.filter((product) => `${product.title} ${product.id}`.toLocaleLowerCase("pt-BR").includes(query));
    elements.productCount.textContent = `${products.length} ${products.length === 1 ? "produto" : "produtos"}`;
    elements.productList.replaceChildren();
    elements.addProduct.disabled = !hasRepositoryAccess();

    if (filtered.length === 0) {
        const empty = document.createElement("p");
        empty.className = "list-empty";
        empty.textContent = products.length === 0 ? "Esta seção ainda não tem produtos." : "Nenhum produto corresponde à busca.";
        elements.productList.append(empty);
    }

    if (query && filtered.length > 0) {
        const hint = document.createElement("p");
        hint.className = "reorder-hint";
        hint.textContent = "Limpe a busca para alterar a ordem dos produtos.";
        elements.productList.append(hint);
    }

    filtered.forEach((product) => {
        const row = document.createElement("div");
        row.className = "product-row";
        row.dataset.productId = product.id;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "product-item";
        button.dataset.productId = product.id;
        button.setAttribute("aria-current", !state.addingProduct && product.id === state.currentProductId ? "true" : "false");
        const image = document.createElement("img");
        image.alt = "";
        image.loading = "lazy";
        image.dataset.imagePath = product.image;
        image.src = "";
        image.addEventListener("error", () => {
            image.removeAttribute("src");
            image.classList.add("image-unavailable");
        });
        const copy = document.createElement("span");
        copy.className = "product-item-copy";
        const title = document.createElement("strong");
        title.textContent = product.title;
        const subline = document.createElement("small");
        subline.textContent = product.visible ? (product.available ? "Disponível" : "Indisponível") : "Oculto no site";
        copy.append(title, subline);
        const dot = document.createElement("span");
        dot.className = "product-dot";
        dot.dataset.available = String(product.available);
        dot.dataset.visible = String(product.visible);
        dot.setAttribute("aria-hidden", "true");
        button.append(image, copy, dot);
        button.addEventListener("click", () => selectProduct(product.id));

        const dragHandle = document.createElement("button");
        dragHandle.type = "button";
        dragHandle.className = "product-drag-handle";
        dragHandle.setAttribute("aria-label", `Reordenar ${product.title}`);
        dragHandle.setAttribute("aria-describedby", "product-reorder-instructions");
        dragHandle.setAttribute("aria-pressed", String(state.keyboardProductDrag?.productId === product.id));
        dragHandle.dataset.productId = product.id;
        dragHandle.dataset.orderDisabled = String(Boolean(query) || products.length < 2);
        dragHandle.title = `Arraste para reordenar ${product.title}; pressione Enter para usar o teclado`;
        dragHandle.addEventListener("pointerdown", startProductDrag);
        dragHandle.addEventListener("keydown", handleProductDragKeydown);
        const dragIcon = document.createElement("span");
        dragIcon.className = "product-drag-icon";
        dragIcon.setAttribute("aria-hidden", "true");
        for (let line = 0; line < 3; line += 1) {
            dragIcon.append(document.createElement("span"));
        }
        dragHandle.append(dragIcon);
        dragHandle.disabled = state.saving || dragHandle.dataset.orderDisabled === "true";
        row.append(button, dragHandle);
        elements.productList.append(row);
        void setImageSource(image, product.image);
    });
    updateSaveControls();
}

async function setImageSource(imageElement, imagePath) {
    if (!imagePath) {
        return;
    }
    try {
        const source = await imageObjectUrl(imagePath);
        if (source && imageElement.isConnected) {
            imageElement.src = source;
        }
    } catch (error) {
        imageElement.classList.add("image-unavailable");
        imageElement.title = error.message;
    }
}

async function selectProduct(productId) {
    if (!await confirmDiscardIfDirty()) {
        return;
    }
    const match = getProductById(currentCatalog(), productId);
    if (!match) {
        showMessage("Não foi possível encontrar este produto no catálogo atual.", "error");
        return;
    }
    state.currentSectionIndex = match.sectionIndex;
    state.currentProductId = productId;
    state.draft = clone(match.product);
    state.addingProduct = false;
    state.dirty = false;
    renderCurrentCatalog();
}

function renderProductEditor() {
    const product = state.draft;
    elements.editorPanel.innerHTML = `
        <div class="editor-header">
            <div>
                <h3>${state.addingProduct ? "Novo produto" : "Informações do produto"}</h3>
                <p>Os campos opcionais podem ficar em branco se não forem necessários.</p>
            </div>
            <span class="unsaved-label">${state.dirty ? "Alterações não salvas" : "Tudo salvo"}</span>
        </div>
        <form id="product-form" novalidate>
            <div class="editor-grid">
                <div class="field">
                    <label for="product-title">Nome do produto <span aria-hidden="true">*</span></label>
                    <input id="product-title" name="title" type="text" required autocomplete="off" value="${escapeHtml(product.title || "")}">
                </div>
                <div class="field">
                    <label for="product-id">ID único <span aria-hidden="true">*</span></label>
                    <input id="product-id" name="id" type="text" required autocomplete="off" value="${escapeHtml(product.id || "")}">
                    <span class="field-hint">Use letras minúsculas, números e hífens.</span>
                </div>
                <div class="field field-full">
                    <label for="product-image">Foto do produto <span aria-hidden="true">*</span></label>
                    <div class="image-field-row">
                        <input id="product-image" name="image" type="text" required autocomplete="off" placeholder="/assets/images/Fotos/…"
                            value="${escapeHtml(product.image || "")}">
                        <button class="button button-secondary" id="browse-images" type="button">Escolher foto</button>
                    </div>
                    <div class="image-preview-card">
                        <img id="product-image-preview" alt="Prévia da foto do produto" src="">
                        <div class="image-preview-copy">
                            <strong id="image-preview-name">Prévia da foto</strong>
                            <span id="image-preview-path">Escolha uma imagem da biblioteca ou envie uma nova.</span>
                        </div>
                    </div>
                </div>
                <div class="field field-full">
                    <label for="product-image-alt">Texto alternativo da foto</label>
                    <input id="product-image-alt" name="imageAlt" type="text" value="${escapeHtml(product.imageAlt || "")}">
                </div>
                <div class="field">
                    <label for="product-price">Preço</label>
                    <input id="product-price" name="price" type="text" placeholder="Ex.: R$ 85,00" value="${escapeHtml(product.price || "")}">
                </div>
                <div class="field">
                    <label for="product-previous-price">Preço anterior</label>
                    <input id="product-previous-price" name="previousPrice" type="text" placeholder="Ex.: R$ 95,00" value="${escapeHtml(product.previousPrice || "")}">
                </div>
                <div class="field field-full">
                    <label for="product-description">Descrição <span class="field-hint">(uma linha por item)</span></label>
                    <textarea id="product-description" name="description">${escapeHtml(textareaFromList(product.description))}</textarea>
                </div>
                <div class="field field-full">
                    <label for="product-details">Detalhes e sabores <span class="field-hint">(uma linha por item)</span></label>
                    <textarea id="product-details" name="details">${escapeHtml(textareaFromList(product.details))}</textarea>
                </div>
                <div class="field field-full">
                    <label for="product-notes">Observações <span class="field-hint">(uma linha por item)</span></label>
                    <textarea id="product-notes" name="notes">${escapeHtml(textareaFromList(product.notes))}</textarea>
                </div>
            </div>
            <div class="status-fields">
                <label class="toggle-card"><input id="product-available" name="available" type="checkbox" ${product.available === true ? "checked" : ""}>
                    <span>Produto disponível</span></label>
                <label class="toggle-card"><input id="product-visible" name="visible" type="checkbox" ${product.visible === true ? "checked" : ""}>
                    <span>Exibir no site</span></label>
            </div>
            <section class="variants-section">
                <div class="subsection-heading">
                    <h4>Variantes e tamanhos</h4>
                    <button class="button button-secondary" id="add-variant" type="button">＋ Adicionar variante</button>
                </div>
                <div class="variant-list" id="variant-list"></div>
            </section>
            <div class="editor-actions">
                <span class="unsaved-label">${state.dirty ? "Alterações não salvas" : "Tudo salvo"}</span>
                <div class="editor-action-buttons">
                    ${state.addingProduct ? "" : `<button class="button button-danger" id="delete-product" type="button" aria-label="Excluir ${escapeHtml(product.title || "produto")}">Excluir produto</button>`}
                    <button class="button button-primary" type="submit">${state.addingProduct ? "Adicionar ao catálogo" : "Salvar alterações"}</button>
                </div>
            </div>
        </form>
    `;

    renderVariants(product.variants || []);
    elements.editorPanel.querySelector("#product-form").addEventListener("input", handleProductInput);
    elements.editorPanel.querySelector("#product-form").addEventListener("change", handleProductInput);
    elements.editorPanel.querySelector("#product-form").addEventListener("submit", (event) => {
        event.preventDefault();
        void saveCurrentCatalog();
    });
    elements.editorPanel.querySelector("#browse-images").addEventListener("click", openImageLibrary);
    elements.editorPanel.querySelector("#add-variant").addEventListener("click", addVariant);
    elements.editorPanel.querySelector("#delete-product")?.addEventListener("click", deleteCurrentProduct);
    void updateProductPreview(product.image);
    updateUnsavedLabel();
}

function renderVariants(variants) {
    const container = elements.editorPanel.querySelector("#variant-list");
    container.replaceChildren();
    variants.forEach((variant, index) => {
        const card = document.createElement("div");
        card.className = "variant-card";
        card.dataset.variantIndex = String(index);
        card.innerHTML = `
            <div class="variant-title"><span>Variante ${index + 1}</span>
                <button class="remove-variant" type="button" data-remove-variant aria-label="Remover variante ${index + 1}">×</button>
            </div>
            <div class="field">
                <label for="variant-label-${index}">Nome ou tamanho</label>
                <input id="variant-label-${index}" data-variant-label type="text" value="${escapeHtml(variant.label || "")}">
            </div>
            <div class="field">
                <label for="variant-price-${index}">Preço</label>
                <input id="variant-price-${index}" data-variant-price type="text" value="${escapeHtml(variant.price || "")}">
            </div>
            <div class="field field-full">
                <label for="variant-details-${index}">Conteúdo e detalhes <span class="field-hint">(uma linha por item)</span></label>
                <textarea id="variant-details-${index}" data-variant-details>${escapeHtml(textareaFromList(variant.details))}</textarea>
            </div>
        `;
        card.querySelector("[data-remove-variant]").addEventListener("click", () => {
            const draft = readProductDraft();
            draft.variants.splice(index, 1);
            state.draft = draft;
            setDirty();
            renderProductEditor();
        });
        container.append(card);
    });
}

function addVariant() {
    const draft = readProductDraft();
    draft.variants = draft.variants || [];
    draft.variants.push({});
    state.draft = draft;
    setDirty();
    renderProductEditor();
    elements.editorPanel.querySelector(`#variant-label-${draft.variants.length - 1}`).focus();
}

function readProductDraft() {
    const form = elements.editorPanel.querySelector("#product-form");
    if (!form) {
        return clone(state.draft);
    }
    const values = new FormData(form);
    const draft = clone(state.draft || {});
    draft.id = String(values.get("id") || "").trim();
    draft.title = String(values.get("title") || "").trim();
    draft.image = String(values.get("image") || "").trim();
    draft.available = elements.editorPanel.querySelector("#product-available").checked;
    draft.visible = elements.editorPanel.querySelector("#product-visible").checked;
    setOptionalField(draft, "imageAlt", String(values.get("imageAlt") || "").trim());
    setOptionalField(draft, "price", String(values.get("price") || "").trim());
    setOptionalField(draft, "previousPrice", String(values.get("previousPrice") || "").trim());
    setOptionalList(draft, "description", String(values.get("description") || ""));
    setOptionalList(draft, "details", String(values.get("details") || ""));
    setOptionalList(draft, "notes", String(values.get("notes") || ""));

    const oldVariants = Array.isArray(state.draft?.variants) ? state.draft.variants : [];
    const variants = Array.from(form.querySelectorAll(".variant-card")).map((card, index) => {
        const variant = clone(oldVariants[index] || {});
        setOptionalField(variant, "label", card.querySelector("[data-variant-label]").value.trim());
        setOptionalField(variant, "price", card.querySelector("[data-variant-price]").value.trim());
        setOptionalList(variant, "details", card.querySelector("[data-variant-details]").value);
        return variant;
    });
    if (variants.length > 0) {
        draft.variants = variants;
    } else {
        delete draft.variants;
    }
    return draft;
}

function handleProductInput(event) {
    if (event.target.id === "product-title" && state.addingProduct && !elements.editorPanel.querySelector("#product-id").dataset.manuallyEdited) {
        elements.editorPanel.querySelector("#product-id").value = slugify(event.target.value);
    }
    if (event.target.id === "product-id") {
        event.target.dataset.manuallyEdited = "true";
    }
    state.draft = readProductDraft();
    setDirty();
    if (event.target.id === "product-image") {
        void updateProductPreview(state.draft.image);
    }
}

async function updateProductPreview(imagePath) {
    const image = elements.editorPanel.querySelector("#product-image-preview");
    if (!image) {
        return;
    }
    image.removeAttribute("src");
    const pathLabel = elements.editorPanel.querySelector("#image-preview-path");
    const nameLabel = elements.editorPanel.querySelector("#image-preview-name");
    pathLabel.textContent = imagePath || "Escolha uma imagem da biblioteca ou envie uma nova.";
    nameLabel.textContent = imagePath ? imagePath.split("/").pop() : "Prévia da foto";
    if (!imagePath) {
        return;
    }
    try {
        image.src = await imageObjectUrl(imagePath);
    } catch (error) {
        showMessage(error.message, "error");
    }
}

async function openImageLibrary() {
    elements.imageSearch.value = "";
    elements.imageDialog.showModal();
    await renderImageLibrary();
    elements.imageSearch.focus();
}

async function renderImageLibrary() {
    const query = elements.imageSearch.value.trim().toLocaleLowerCase("pt-BR");
    const images = state.images.filter((image) => image.relativePath.toLocaleLowerCase("pt-BR").includes(query));
    elements.imageLibrary.replaceChildren();
    elements.imageLibraryCount.textContent = `${images.length} ${images.length === 1 ? "imagem" : "imagens"}`;
    if (images.length === 0) {
        const empty = document.createElement("p");
        empty.className = "library-empty";
        empty.textContent = "Nenhuma imagem encontrada. Envie uma nova foto do computador.";
        elements.imageLibrary.append(empty);
        return;
    }

    for (const item of images) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "library-item";
        const image = document.createElement("img");
        image.alt = "";
        image.loading = "lazy";
        const filename = document.createElement("span");
        filename.textContent = item.relativePath;
        button.append(image, filename);
        button.addEventListener("click", () => chooseImage(item.path));
        elements.imageLibrary.append(button);
        void setImageSource(image, item.path);
    }
}

function chooseImage(imagePath) {
    if (elements.noticeEditor.hidden) {
        const input = elements.editorPanel.querySelector("#product-image");
        if (!input) {
            return;
        }
        input.value = imagePath;
        state.draft = readProductDraft();
        void updateProductPreview(imagePath);
    } else {
        const input = elements.noticeEditor.querySelector("#notice-image");
        input.value = imagePath;
        state.noticeDraft = readNoticeDraft();
        updateNoticePreview(imagePath);
    }
    setDirty();
    elements.imageDialog.close();
}

async function uploadImage(file) {
    if (!file || !hasRepositoryAccess()) {
        return;
    }
    const extension = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".")).toLowerCase() : "";
    if (!IMAGE_EXTENSIONS.has(extension)) {
        showMessage("Escolha uma imagem PNG, JPG, WebP, GIF ou AVIF.", "error");
        return;
    }
    if (file.size > 25 * 1024 * 1024) {
        showMessage("A imagem deve ter até 25 MB.", "error");
        return;
    }
    try {
        const isProductUpload = elements.noticeEditor.hidden;
        const baseName = file.name.slice(0, file.name.lastIndexOf("."));
        const safeName = `${slugify(baseName)}${extension}`;
        let image;
        if (state.serverMode) {
            const folder = isProductUpload ? "Fotos" : "";
            const response = await serverRequest(
                `/api/image?folder=${encodeURIComponent(folder)}&name=${encodeURIComponent(safeName)}`,
                {
                    method: "POST",
                    headers: { "Content-Type": file.type || "application/octet-stream" },
                    body: file
                }
            );
            image = await response.json();
            state.objectUrls.set(image.path, URL.createObjectURL(file));
        } else {
            const assets = await state.rootHandle.getDirectoryHandle("assets");
            const imagesDirectory = await assets.getDirectoryHandle("images");
            const targetDirectory = isProductUpload
                ? await imagesDirectory.getDirectoryHandle("Fotos", { create: true })
                : imagesDirectory;
            let candidate = safeName;
            let suffix = 2;
            while (true) {
                try {
                    await targetDirectory.getFileHandle(candidate);
                    candidate = `${slugify(baseName)}-${suffix}${extension}`;
                    suffix += 1;
                } catch (error) {
                    if (error.name !== "NotFoundError") {
                        throw error;
                    }
                    break;
                }
            }
            const imageHandle = await targetDirectory.getFileHandle(candidate, { create: true });
            const writable = await imageHandle.createWritable();
            await writable.write(file);
            await writable.close();
            const relativeDirectory = isProductUpload ? "Fotos/" : "";
            const imagePath = `/assets/images/${relativeDirectory}${candidate}`;
            state.objectUrls.set(imagePath, URL.createObjectURL(await imageHandle.getFile()));
            image = {
                path: imagePath,
                name: candidate,
                relativePath: `${relativeDirectory}${candidate}`,
                handle: imageHandle
            };
        }
        state.images.push(image);
        state.images.sort((a, b) => a.relativePath.localeCompare(b.relativePath, "pt-BR", { sensitivity: "base" }));
        elements.imageSearch.value = image.name;
        await renderImageLibrary();
        chooseImage(image.path);
        showMessage(`Foto copiada para assets/images/${image.relativePath}.`);
    } catch (error) {
        showMessage(`Não foi possível copiar a foto: ${error.message}`, "error");
    }
}

function readNoticeDraft() {
    const draft = clone(state.noticeDraft || currentCatalog().notice);
    draft.title = elements.noticeEditor.querySelector("#notice-title").value.trim();
    draft.image = elements.noticeEditor.querySelector("#notice-image").value.trim();
    setOptionalField(draft, "imageAlt", elements.noticeEditor.querySelector("#notice-image-alt").value.trim());
    setOptionalList(draft, "description", elements.noticeEditor.querySelector("#notice-description").value);
    return draft;
}

function renderNoticeEditor(notice) {
    state.noticeDraft = clone(notice);
    elements.noticeEditor.hidden = false;
    elements.noticeEditor.innerHTML = `
        <h3>Aviso desta página</h3>
        <p>Edite o conteúdo exibido na página sem alterar a estrutura do catálogo.</p>
        <form id="notice-form" novalidate>
            <div class="notice-grid">
                <div class="notice-fields">
                    <div class="notice-field field">
                        <label for="notice-title">Título <span aria-hidden="true">*</span></label>
                        <input id="notice-title" type="text" value="${escapeHtml(notice.title || "")}">
                    </div>
                    <div class="notice-field field">
                        <label for="notice-description">Descrição <span class="field-hint">(uma linha por item)</span></label>
                        <textarea id="notice-description">${escapeHtml(textareaFromList(notice.description))}</textarea>
                    </div>
                    <div class="notice-field field">
                        <label for="notice-image">Imagem do aviso <span aria-hidden="true">*</span></label>
                        <div class="image-field-row">
                            <input id="notice-image" type="text" required value="${escapeHtml(notice.image || "")}">
                            <button class="button button-secondary" id="browse-notice-images" type="button">Escolher foto</button>
                        </div>
                    </div>
                    <div class="notice-field field">
                        <label for="notice-image-alt">Texto alternativo da imagem</label>
                        <input id="notice-image-alt" type="text" value="${escapeHtml(notice.imageAlt || "")}">
                    </div>
                </div>
                <div class="image-preview-card">
                    <img id="notice-image-preview" alt="Prévia da imagem do aviso" src="">
                    <div class="image-preview-copy"><strong id="notice-image-name">Prévia do aviso</strong>
                        <span id="notice-image-path">${escapeHtml(notice.image || "")}</span></div>
                </div>
            </div>
            <div class="editor-actions">
                <span class="unsaved-label">${state.dirty ? "Alterações não salvas" : "Tudo salvo"}</span>
                <button class="button button-primary" type="submit">Salvar aviso</button>
            </div>
        </form>
    `;
    elements.noticeEditor.querySelector("#notice-form").addEventListener("input", (event) => {
        state.noticeDraft = readNoticeDraft();
        setDirty();
        if (event.target.id === "notice-image") {
            updateNoticePreview(state.noticeDraft.image);
        }
    });
    elements.noticeEditor.querySelector("#notice-form").addEventListener("submit", (event) => {
        event.preventDefault();
        void saveCurrentCatalog();
    });
    elements.noticeEditor.querySelector("#browse-notice-images").addEventListener("click", openImageLibrary);
    void updateNoticePreview(notice.image);
}

async function updateNoticePreview(imagePath) {
    const image = elements.noticeEditor.querySelector("#notice-image-preview");
    if (!image) {
        return;
    }
    image.removeAttribute("src");
    elements.noticeEditor.querySelector("#notice-image-path").textContent = imagePath || "";
    elements.noticeEditor.querySelector("#notice-image-name").textContent = imagePath ? imagePath.split("/").pop() : "Prévia do aviso";
    if (imagePath) {
        try {
            image.src = await imageObjectUrl(imagePath);
        } catch (error) {
            showMessage(error.message, "error");
        }
    }
}

function validateCatalog(catalog, availableImages = state.images) {
    if (!catalog || typeof catalog !== "object" || Array.isArray(catalog)) {
        throw new Error("O conteúdo do catálogo precisa ser um objeto JSON.");
    }
    if (catalog.pageNote && (!validText(catalog.pageNote.title) || !validText(catalog.pageNote.description))) {
        throw new Error("Preencha o título e a descrição complementar da página.");
    }
    if (catalog.notice) {
        if (!validText(catalog.notice.title) || !validText(catalog.notice.image)) {
            throw new Error("Preencha o título e a imagem do aviso.");
        }
        validateImageReference(catalog.notice.image, availableImages);
        validateTextList(catalog.notice.description, "descrição do aviso");
        if (catalog.notice.imageAlt !== undefined && typeof catalog.notice.imageAlt !== "string") {
            throw new Error("O texto alternativo da imagem do aviso está inválido.");
        }
    }
    if (!catalog.notice && (!Array.isArray(catalog.sections) || catalog.sections.length === 0)) {
        throw new Error("O catálogo precisa conter pelo menos uma seção ou um aviso.");
    }
    if (catalog.sections !== undefined && !Array.isArray(catalog.sections)) {
        throw new Error("As seções do catálogo estão inválidas.");
    }

    const ids = new Set();
    (catalog.sections || []).forEach((section, sectionIndex) => {
        if (!section || !Array.isArray(section.products)) {
            throw new Error(`A seção ${sectionIndex + 1} precisa ter uma lista de produtos.`);
        }
        if (section.title !== undefined && !validText(section.title)) {
            throw new Error(`Preencha o título da seção ${sectionIndex + 1}.`);
        }
        if (section.layout !== undefined && !["kitfes", "kitfest"].includes(section.layout)) {
            throw new Error(`O layout da seção ${sectionIndex + 1} não é válido.`);
        }
        section.products.forEach((product, productIndex) => {
            const label = product.title || `produto ${productIndex + 1}`;
            if (!validText(product.id) || !validText(product.title) || !validText(product.image)) {
                throw new Error(`Preencha ID, nome e imagem de ${label}.`);
            }
            if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(product.id)) {
                throw new Error(`O ID de “${label}” deve conter apenas letras minúsculas, números e hífens.`);
            }
            if (ids.has(product.id)) {
                throw new Error(`O ID “${product.id}” já existe nesta página.`);
            }
            ids.add(product.id);
            if (typeof product.available !== "boolean" || typeof product.visible !== "boolean") {
                throw new Error(`Defina os dois status de “${label}”.`);
            }
            validateImageReference(product.image, availableImages);
            if (product.imageAlt !== undefined && typeof product.imageAlt !== "string") {
                throw new Error(`O texto alternativo da imagem de “${label}” está inválido.`);
            }
            ["description", "details", "notes"].forEach((field) => validateTextList(product[field], `${field} de “${label}”`));
            ["price", "previousPrice"].forEach((field) => {
                if (product[field] !== undefined && !validText(product[field])) {
                    throw new Error(`O campo ${field} de “${label}” não pode ficar vazio.`);
                }
            });
            if (product.previousPrice !== undefined && product.price === undefined) {
                throw new Error(`Preencha o preço atual de “${label}” antes do preço anterior.`);
            }
            if (product.variants !== undefined && !Array.isArray(product.variants)) {
                throw new Error(`As variantes de “${label}” estão inválidas.`);
            }
            (product.variants || []).forEach((variant, variantIndex) => {
                if (!variant || typeof variant !== "object" || Array.isArray(variant)) {
                    throw new Error(`A variante ${variantIndex + 1} de “${label}” está inválida.`);
                }
                ["label", "price"].forEach((field) => {
                    if (variant[field] !== undefined && !validText(variant[field])) {
                        throw new Error(`Preencha o campo ${field} da variante ${variantIndex + 1} de “${label}”.`);
                    }
                });
                validateTextList(variant.details, `detalhes da variante ${variantIndex + 1} de “${label}”`);
            });
        });
    });
}

function validText(value) {
    return typeof value === "string" && value.trim() !== "";
}

function validateTextList(value, label) {
    if (value !== undefined && (!Array.isArray(value) || value.some((item) => typeof item !== "string"))) {
        throw new Error(`A lista de ${label} está inválida.`);
    }
}

function validateImageReference(imagePath, availableImages = state.images) {
    const segments = imageRelativePath(imagePath);
    if (!segments) {
        throw new Error(`A imagem “${imagePath}” deve estar dentro de assets/images/.`);
    }
    if (!availableImages.some((image) => image.path === imagePath)) {
        throw new Error(`A imagem “${imagePath}” não foi encontrada em assets/images/.`);
    }
}

function createUpdatedCatalog() {
    const updated = clone(currentCatalog());
    if (state.noticeDraft) {
        updated.notice = clone(state.noticeDraft);
    }
    if (state.pageNoteDraft) {
        updated.pageNote = { ...updated.pageNote, ...state.pageNoteDraft };
    }
    if (state.draft) {
        const draft = readProductDraft();
        if (state.addingProduct) {
            const section = updated.sections[state.currentSectionIndex];
            if (!section) {
                throw new Error("Escolha uma seção antes de adicionar o produto.");
            }
            section.products.push(draft);
        } else {
            const match = getProductById(updated, state.currentProductId);
            if (!match) {
                throw new Error("O produto que você está editando não está mais no catálogo.");
            }
            updated.sections[match.sectionIndex].products[match.productIndex] = draft;
        }
    }
    if (state.productOrderDraft) {
        const section = updated.sections[state.productOrderDraft.sectionIndex];
        if (!section) {
            throw new Error("A seção dos produtos reordenados não existe mais.");
        }
        const productsById = new Map(section.products.map((product) => [product.id, product]));
        const orderedProducts = state.productOrderDraft.ids
            .map((id) => productsById.get(id))
            .filter(Boolean);
        const orderedIds = new Set(orderedProducts.map((product) => product.id));
        section.products = [
            ...orderedProducts,
            ...section.products.filter((product) => !orderedIds.has(product.id))
        ];
    }
    validateCatalog(updated);
    return updated;
}

async function writeCatalogFile(fileName, catalog) {
    if (state.serverMode) {
        await serverRequest(`/api/catalog?file=${encodeURIComponent(fileName)}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json; charset=utf-8" },
            body: `${JSON.stringify(catalog, null, 2)}\n`
        });
        return;
    }
    const dataDirectory = await state.rootHandle.getDirectoryHandle("data");
    const fileHandle = await dataDirectory.getFileHandle(fileName, { create: false });
    const writable = await fileHandle.createWritable();
    await writable.write(`${JSON.stringify(catalog, null, 2)}\n`);
    await writable.close();
}

function notifyPreviewTabs() {
    if (!state.serverMode) {
        return;
    }
    const channel = new BroadcastChannel("balduccis-site-preview");
    channel.postMessage("catalog-saved");
    channel.close();
}

async function saveCurrentCatalog() {
    if (!hasRepositoryAccess() || !state.currentCatalogId) {
        showMessage(state.serverMode ? "Conecte-se ao servidor local." : "Abra primeiro a pasta do site.", "error");
        return;
    }
    if (state.saving) {
        return;
    }
    state.saving = true;
    updateSaveControls();
    try {
        if (state.draft && !elements.noticeEditor.hidden) {
            state.draft = null;
        } else if (state.draft) {
            state.draft = readProductDraft();
        }
        if (state.noticeDraft && !elements.noticeEditor.hidden) {
            state.noticeDraft = readNoticeDraft();
        }
        if (state.pageNoteDraft) {
            state.pageNoteDraft = {
                title: elements.pageNotePanel.querySelector("#page-note-title").value.trim(),
                description: elements.pageNotePanel.querySelector("#page-note-description").value.trim()
            };
        }
        const updated = createUpdatedCatalog();
        const meta = catalogMeta();
        await writeCatalogFile(meta.file, updated);
        notifyPreviewTabs();
        state.catalogs.set(meta.id, updated);
        state.productOrderDraft = null;
        if (state.draft && state.addingProduct) {
            state.currentProductId = state.draft.id;
            state.addingProduct = false;
        } else if (state.draft) {
            state.currentProductId = state.draft.id;
        }
        if (state.draft) {
            const match = getProductById(updated, state.currentProductId);
            if (match) {
                state.draft = clone(match.product);
            }
        }
        state.noticeDraft = updated.notice ? clone(updated.notice) : null;
        state.pageNoteDraft = null;
        setDirty(false);
        renderNavigation();
        renderCurrentCatalog();
        showMessage(`“${meta.title}” salvo em data/${meta.file}.`);
    } catch (error) {
        showMessage(`Não foi possível salvar: ${error.message}`, "error");
    } finally {
        state.saving = false;
        updateSaveControls();
    }
}

async function deleteCurrentProduct() {
    if (state.saving || state.addingProduct || !state.draft || !state.currentProductId || !hasRepositoryAccess()) {
        return;
    }
    if (state.pageNoteDraft) {
        showMessage("Salve as alterações da página antes de excluir o produto.", "error");
        return;
    }
    if (state.productOrderDraft) {
        showMessage("Salve as alterações de ordem antes de excluir um produto.", "error");
        return;
    }

    const productTitle = state.draft.title || "este produto";
    if (!window.confirm(`Você tem certeza que deseja excluir ${productTitle}?`)) {
        return;
    }

    state.saving = true;
    updateSaveControls();
    try {
        const updated = clone(currentCatalog());
        const match = getProductById(updated, state.currentProductId);
        if (!match) {
            throw new Error("O produto que você está tentando excluir não está mais no catálogo.");
        }
        const imagePath = match.product.image;
        const sectionIndex = match.sectionIndex;
        updated.sections[sectionIndex].products.splice(match.productIndex, 1);
        validateCatalog(updated);

        const meta = catalogMeta();
        await writeCatalogFile(meta.file, updated);
        state.catalogs.set(meta.id, updated);
        state.currentSectionIndex = sectionIndex;
        const nextProduct = updated.sections[sectionIndex].products[0];
        state.currentProductId = nextProduct?.id || null;
        state.draft = nextProduct ? clone(nextProduct) : null;
        state.addingProduct = false;
        state.dirty = false;
        state.productOrderDraft = null;
        state.keyboardProductDrag = null;
        renderNavigation();
        renderCurrentCatalog();

        try {
            const photoResult = await removeUnusedProductImage(imagePath);
            if (photoResult === "deleted") {
                showMessage(`“${productTitle}” e sua foto foram excluídos do catálogo.`);
            } else if (photoResult === "shared") {
                showMessage(`“${productTitle}” foi excluído. A foto foi mantida porque ainda é usada em outra parte do site.`);
            } else {
                showMessage(`“${productTitle}” foi excluído. O arquivo da foto foi mantido fora de assets/images/Fotos/.`);
            }
        } catch (error) {
            showMessage(`“${productTitle}” foi excluído, mas não foi possível remover a foto: ${error.message}`, "error");
        }
    } catch (error) {
        showMessage(`Não foi possível excluir o produto: ${error.message}`, "error");
    } finally {
        state.saving = false;
        updateSaveControls();
    }
}

async function addProduct() {
    if (!await confirmDiscardIfDirty()) {
        return;
    }
    const section = currentSection();
    if (!section) {
        showMessage("Esta página não tem uma seção de produtos para adicionar itens.", "error");
        return;
    }
    state.currentProductId = null;
    state.draft = {
        id: "novo-produto",
        title: "",
        image: "",
        available: true,
        visible: true
    };
    state.addingProduct = true;
    state.dirty = true;
    renderCurrentCatalog();
    elements.editorPanel.querySelector("#product-title").focus();
    setDirty();
}

async function changeSection(sectionIndex) {
    if (!await confirmDiscardIfDirty()) {
        elements.sectionSelect.value = String(state.currentSectionIndex);
        return;
    }
    state.currentSectionIndex = sectionIndex;
    state.currentProductId = currentSection()?.products[0]?.id || null;
    state.draft = state.currentProductId ? clone(currentSection().products[0]) : null;
    state.addingProduct = false;
    state.dirty = false;
    renderCurrentCatalog();
}

function handleImageSearch() {
    void renderImageLibrary();
}

function handleBeforeUnload(event) {
    if (state.dirty) {
        event.preventDefault();
        event.returnValue = "";
    }
}

function registerEvents() {
    elements.chooseFolder.addEventListener("click", chooseRepositoryFolder);
    elements.chooseFolderEmpty.addEventListener("click", chooseRepositoryFolder);
    elements.previewSite.addEventListener("click", (event) => {
        if (state.dirty || !state.serverConnected) {
            event.preventDefault();
            return;
        }
    });
    elements.serverAccess.addEventListener("submit", async (event) => {
        event.preventDefault();
        await connectToServer();
    });
    elements.saveCatalog.addEventListener("click", saveCurrentCatalog);
    elements.themeToggle.addEventListener("click", toggleTheme);
    elements.addProduct.addEventListener("click", addProduct);
    elements.productSearch.addEventListener("input", renderProductList);
    elements.sectionSelect.addEventListener("change", () => changeSection(Number(elements.sectionSelect.value)));
    elements.closeImageDialog.addEventListener("click", () => elements.imageDialog.close());
    elements.imageSearch.addEventListener("input", handleImageSearch);
    elements.uploadImage.addEventListener("change", async () => {
        const [file] = elements.uploadImage.files || [];
        await uploadImage(file);
        elements.uploadImage.value = "";
    });
    document.addEventListener("pointermove", handleProductDragPointerMove, { passive: false });
    document.addEventListener("pointerup", finishProductDrag);
    document.addEventListener("pointercancel", (event) => finishProductDrag(event, false));
    window.addEventListener("blur", cancelProductDrag);
    window.addEventListener("beforeunload", handleBeforeUnload);
}

function initialize() {
    initializeTheme();
    registerEvents();
    if (state.serverMode) {
        elements.currentPageTitle.textContent = "Conecte ao computador";
        elements.currentPageDescription.textContent = "Digite o código exibido no terminal que iniciou o servidor local.";
        elements.chooseFolder.textContent = "Conectar ao computador";
        elements.chooseFolderEmpty.hidden = true;
        elements.serverAccess.hidden = false;
        elements.emptyState.querySelector("h3").textContent = "Conecte ao servidor local";
        elements.emptyState.querySelector("p").textContent = "O catálogo será editado diretamente nos arquivos deste computador enquanto o servidor estiver ligado.";
        elements.emptyState.querySelector("small").textContent = "Mantenha o terminal aberto e use apenas uma rede local confiável.";
        document.querySelector(".brand").href = "/";
        setConnectionStatus("Servidor local disponível");
    } else if (!supportsLocalEditing()) {
        elements.currentPageTitle.textContent = "Navegador incompatível";
        elements.currentPageDescription.textContent = "Use uma versão recente do Google Chrome ou Microsoft Edge para permitir o acesso local aos arquivos.";
        showMessage("Este editor usa a API de acesso a arquivos do navegador. Abra-o no Chrome ou Edge.", "error");
    }
}

initialize();
