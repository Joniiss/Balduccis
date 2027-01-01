class MobileNavbar {
    constructor(mobileMenu, menuDesktop, navLinks) {
        this.mobileMenu = document.querySelector(mobileMenu);
        this.menuDesktop = document.querySelector(menuDesktop);
        this.navLinks = document.querySelectorAll(navLinks);
        this.activeClass = "active";

        this.handleClick = this.handleClick.bind(this);
        this.handleKeydown = this.handleKeydown.bind(this);
        this.handleDocumentKeydown = this.handleDocumentKeydown.bind(this);
        this.closeMenu = this.closeMenu.bind(this);
    }

    handleClick() {
        if (!this.menuDesktop) {
            console.error("menuDesktop element not found");
            return;
        }

        const isOpen = this.menuDesktop.classList.toggle(this.activeClass);
        this.mobileMenu.setAttribute("aria-expanded", String(isOpen));
        this.mobileMenu.setAttribute("aria-label", isOpen ? "Fechar menu" : "Abrir menu");
        document.body.classList.toggle("menu-open", isOpen);
    }

    handleKeydown(event) {
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            this.handleClick();
        }
    }

    handleDocumentKeydown(event) {
        if (event.key === "Escape" && this.menuDesktop && this.menuDesktop.classList.contains(this.activeClass)) {
            this.closeMenu();
            this.mobileMenu.focus();
        }
    }

    closeMenu() {
        if (this.menuDesktop && this.menuDesktop.classList.contains(this.activeClass)) {
            this.menuDesktop.classList.remove(this.activeClass);
            this.mobileMenu.setAttribute("aria-expanded", "false");
            this.mobileMenu.setAttribute("aria-label", "Abrir menu");
            document.body.classList.remove("menu-open");
        }
    }

    init() {
        if (!this.mobileMenu) {
            console.error("mobileMenu element not found");
            return this;
        }

        this.mobileMenu.addEventListener("click", this.handleClick);
        this.mobileMenu.addEventListener("keydown", this.handleKeydown);
        document.addEventListener("keydown", this.handleDocumentKeydown);

        this.navLinks.forEach((link) => {
            link.addEventListener("click", this.closeMenu);
        });
        if (!this.menuDesktop) {
            console.error("menuDesktop element not found");
        }

        return this;
    }
}

document.addEventListener("DOMContentLoaded", () => {
    const mobileNavbar = new MobileNavbar(
        ".mobile-menu",
        ".menu-desktop",
        ".nav-list a"
    );
    mobileNavbar.init();
});
