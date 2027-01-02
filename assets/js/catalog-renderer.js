function requireText(value, field) {
    if (typeof value !== "string" || value.trim() === "") {
        throw new Error(`Campo inválido no catálogo: ${field}`);
    }
}

function requireTextList(value, field) {
    if (value === undefined) {
        return;
    }
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
        throw new Error(`Lista inválida no catálogo: ${field}`);
    }
}

function validateCatalog(catalog) {
    if (!catalog || typeof catalog !== "object" || Array.isArray(catalog)) {
        throw new Error("O arquivo do catálogo não contém um objeto válido.");
    }

    if (!catalog.notice && (!Array.isArray(catalog.sections) || catalog.sections.length === 0)) {
        throw new Error("O catálogo precisa conter produtos ou um aviso.");
    }

    if (catalog.pageNote) {
        requireText(catalog.pageNote.title, "pageNote.title");
        requireText(catalog.pageNote.description, "pageNote.description");
    }

    if (catalog.notice) {
        requireText(catalog.notice.image, "notice.image");
        requireText(catalog.notice.title, "notice.title");
        if (catalog.notice.imageAlt !== undefined && typeof catalog.notice.imageAlt !== "string") {
            throw new Error("O campo notice.imageAlt deve ser um texto.");
        }
        requireTextList(catalog.notice.description, "notice.description");
    }

    if (catalog.sections !== undefined && !Array.isArray(catalog.sections)) {
        throw new Error("A propriedade sections deve ser uma lista.");
    }

    const productIds = new Set();
    (catalog.sections || []).forEach((section, sectionIndex) => {
        if (!section || typeof section !== "object" || Array.isArray(section) || !Array.isArray(section.products)) {
            throw new Error(`Seção inválida no catálogo: ${sectionIndex + 1}`);
        }
        if (section.title !== undefined) {
            requireText(section.title, `sections[${sectionIndex}].title`);
        }
        if (section.layout !== undefined && !["kitfes", "kitfest"].includes(section.layout)) {
            throw new Error(`Layout inválido na seção: ${sectionIndex + 1}`);
        }

        section.products.forEach((product, productIndex) => {
            const field = `sections[${sectionIndex}].products[${productIndex}]`;
            if (!product || typeof product !== "object" || Array.isArray(product)) {
                throw new Error(`Produto inválido em ${field}.`);
            }
            requireText(product.id, `${field}.id`);
            requireText(product.title, `${field}.title`);
            requireText(product.image, `${field}.image`);
            if (product.imageAlt !== undefined && typeof product.imageAlt !== "string") {
                throw new Error(`O campo ${field}.imageAlt deve ser um texto.`);
            }
            if (typeof product.available !== "boolean" || typeof product.visible !== "boolean") {
                throw new Error(`Defina available e visible como booleanos em ${field}.`);
            }
            if (productIds.has(product.id)) {
                throw new Error(`ID de produto duplicado no catálogo: ${product.id}`);
            }
            productIds.add(product.id);
            ["description", "details", "notes"].forEach((key) => requireTextList(product[key], `${field}.${key}`));

            if (product.price !== undefined) {
                requireText(product.price, `${field}.price`);
            }
            if (product.previousPrice !== undefined) {
                requireText(product.previousPrice, `${field}.previousPrice`);
                if (product.price === undefined) {
                    throw new Error(`Defina price junto com previousPrice em ${field}.`);
                }
            }
            if (product.variants !== undefined) {
                if (!Array.isArray(product.variants)) {
                    throw new Error(`A propriedade ${field}.variants deve ser uma lista.`);
                }
                product.variants.forEach((variant, variantIndex) => {
                    const variantField = `${field}.variants[${variantIndex}]`;
                    if (!variant || typeof variant !== "object" || Array.isArray(variant)) {
                        throw new Error(`Variante inválida em ${variantField}.`);
                    }
                    ["label", "price"].forEach((key) => {
                        if (variant[key] !== undefined) {
                            requireText(variant[key], `${variantField}.${key}`);
                        }
                    });
                    requireTextList(variant.details, `${variantField}.details`);
                });
            }
        });
    });
}

function appendText(parent, tagName, className, text) {
    const element = document.createElement(tagName);
    if (className) {
        element.className = className;
    }
    element.textContent = text;
    parent.append(element);
    return element;
}

function appendList(parent, items) {
    if (!items || items.length === 0) {
        return;
    }
    const list = document.createElement("ul");
    list.className = "desc product-list";
    items.forEach((item) => appendText(list, "li", "", item));
    parent.append(list);
}

function appendPrice(parent, product) {
    if (product.previousPrice) {
        const price = document.createElement("p");
        price.className = "preco preco-promocional";
        const previous = document.createElement("del");
        previous.className = "preco-anterior";
        previous.textContent = product.previousPrice;
        const current = document.createElement("span");
        current.className = "preco-atual";
        current.textContent = product.price;
        price.append(previous, current);
        parent.append(price);
    } else if (product.price) {
        appendText(parent, "p", "preco", product.price);
    }
}

function renderProduct(product) {
    const card = document.createElement("article");
    card.className = "tortas";

    const photo = document.createElement("div");
    photo.className = "product-photo";
    const image = document.createElement("img");
    image.src = product.image;
    image.alt = product.imageAlt || product.title;
    image.loading = "lazy";
    image.addEventListener("error", () => {
        console.error(`Não foi possível carregar a imagem do produto "${product.id}": ${product.image}`);
        photo.classList.add("product-photo-error");
    });
    photo.append(image);

    if (!product.available) {
        const status = appendText(photo, "span", "product-status", "Indisponível");
        status.setAttribute("role", "img");
        status.setAttribute("aria-label", `${product.title}: indisponível`);
    }

    const content = document.createElement("div");
    content.className = "textotorta";
    appendText(content, "h2", "titulo", product.title);
    (product.description || []).forEach((description) => appendText(content, "p", "desc", description));

    if (product.variants) {
        product.variants.forEach((variant) => {
            const variantElement = document.createElement("div");
            variantElement.className = "product-variant";
            if (variant.label) {
                appendText(variantElement, "h3", "titulo", variant.label);
            }
            appendList(variantElement, variant.details);
            if (variant.price) {
                appendText(variantElement, "p", "preco", variant.price);
            }
            content.append(variantElement);
        });
    }

    appendPrice(content, product);
    appendList(content, product.details);
    (product.notes || []).forEach((note) => appendText(content, "p", "desc product-note", note));
    card.append(photo, content);
    return card;
}

function renderNotice(root, notice) {
    const section = document.createElement("section");
    section.className = "botoesgigantes boloSemana";
    const card = document.createElement("article");
    card.className = "botao boloSemana";
    const image = document.createElement("img");
    image.src = notice.image;
    image.alt = notice.imageAlt || "";
    image.addEventListener("error", () => {
        console.error(`Não foi possível carregar a imagem do aviso: ${notice.image}`);
    });
    appendText(card, "h1", "", notice.title);
    card.prepend(image);
    (notice.description || []).forEach((description) => appendText(card, "p", "desc", description));
    section.append(card);
    root.append(section);
}

function renderCatalog(root, catalog) {
    root.replaceChildren();

    if (catalog.pageNote) {
        const note = document.createElement("aside");
        note.className = "catalog-note";
        note.setAttribute("aria-label", "Informação sobre o tamanho das tortas");
        appendText(note, "strong", "", catalog.pageNote.title);
        appendText(note, "span", "", catalog.pageNote.description);
        root.append(note);
    }

    if (catalog.notice) {
        renderNotice(root, catalog.notice);
    }

    (catalog.sections || []).forEach((section) => {
        if (section.title) {
            appendText(root, "h2", "faixa", section.title);
        }
        const grid = document.createElement("section");
        grid.className = `cont-divs${section.layout ? ` ${section.layout}` : ""}`;
        grid.setAttribute("aria-label", section.title || "Produtos");
        section.products.filter((product) => product.visible).forEach((product) => {
            grid.append(renderProduct(product));
        });
        root.append(grid);
    });
}

async function loadCatalog(root) {
    const catalogPath = root.dataset.catalog;
    requireText(catalogPath, "data-catalog");

    const response = await fetch(catalogPath);
    if (!response.ok) {
        throw new Error(`Falha ao carregar ${catalogPath}: HTTP ${response.status}`);
    }

    const catalog = await response.json();
    validateCatalog(catalog);
    renderCatalog(root, catalog);
}

document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("[data-catalog]").forEach((root) => {
        loadCatalog(root).catch((error) => {
            console.error("Falha ao carregar o catálogo de produtos.", error);
            root.replaceChildren();
            const message = document.createElement("p");
            message.className = "catalog-error";
            message.setAttribute("role", "alert");
            message.textContent = "Não foi possível carregar o cardápio. Tente novamente mais tarde.";
            root.append(message);
        });
    });
});
