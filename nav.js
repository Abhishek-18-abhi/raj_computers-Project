document.addEventListener("DOMContentLoaded", () => {
    const menuIcon = document.getElementById("menu-icon");
    const navLinks = document.getElementById("nav-links");
    if (menuIcon && navLinks) {
        menuIcon.addEventListener("click", () => {
            navLinks.classList.toggle("active");
        });

        navLinks.querySelectorAll("a").forEach((link) => {
            link.addEventListener("click", () => {
                navLinks.classList.remove("active");
            });
        });
    }

    // Only redirect to local Node.js :3000 when previewed via VS Code Live Server (:5500) or file://
    if (window.location.port === "5500" || window.location.protocol === "file:") {
        const apiBase = "http://127.0.0.1:3000";
        document.querySelectorAll("form[action^='/']").forEach((form) => {
            form.setAttribute("action", apiBase + form.getAttribute("action"));
        });
        document.querySelectorAll("a[href='/logout']").forEach((link) => {
            link.setAttribute("href", apiBase + "/logout");
        });
    }
});
