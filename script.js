const slides = [...document.querySelectorAll(".hero-slide")];
const dots = [...document.querySelectorAll(".dot")];
let current = 0;
let timer;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

function showSlide(next) {
    next = (next + slides.length) % slides.length;
    if (next === current) return;

    const old = slides[current];
    const incoming = slides[next];

    old.classList.remove("active");
    old.classList.add("prev");
    incoming.classList.add("active");
    incoming.classList.remove("prev");

    setTimeout(() => old.classList.remove("prev"), 900);

    dots.forEach((dot, i) => dot.classList.toggle("active", i === next));
    current = next;
}

function nextSlide() {
    showSlide(current + 1);
}

function restartAutoPlay() {
    clearInterval(timer);
    if (reducedMotion.matches) return;
    timer = setInterval(nextSlide, 5000); // 5 seconds
}

dots.forEach((dot, index) => {
    dot.addEventListener("click", () => {
        showSlide(index);
        restartAutoPlay();
    });
});

const hero = document.querySelector(".hero");
let pointerStart = null;

hero.addEventListener("pointerdown", e => {
    if (e.target.closest("button, a")) return;
    pointerStart = e.clientX;
    hero.setPointerCapture?.(e.pointerId);
});

hero.addEventListener("pointerup", e => {
    if (pointerStart === null) return;
    const distance = e.clientX - pointerStart;
    if (Math.abs(distance) > 45) {
        // Drag/swipe left = next; drag/swipe right = previous.
        showSlide(distance < 0 ? current + 1 : current - 1);
        restartAutoPlay();
    }
    pointerStart = null;
});

document.querySelectorAll(".portal-btn").forEach(btn => {
    btn.addEventListener("click", () => {
        // All portal buttons intentionally navigate to login.html
    });
});

const menu = document.querySelector(".main-nav");
const toggle = document.querySelector(".menu-toggle");
toggle?.addEventListener("click", () => {
    const open = menu.classList.toggle("open");
    toggle.setAttribute("aria-expanded", String(open));
});

document.querySelectorAll(".main-nav a").forEach(link => {
    link.addEventListener("click", () => {
        menu.classList.remove("open");
        toggle?.setAttribute("aria-expanded", "false");
    });
});

restartAutoPlay();
reducedMotion.addEventListener("change", restartAutoPlay);

/* =========================================================
   EXTRACTED LIQUID-GLASS LOGIN LOGIC
   ========================================================= */
/* =========================================================
   WELCOME PUBLIC SCHOOL
   LIQUID GLASS LOGIN
   ========================================================= */

/* =========================================================
   ELEMENTS
   ========================================================= */

const loginForm = document.getElementById("loginForm");

const loginButton = document.getElementById("loginButton");

const passwordInput = document.getElementById("password");

const passwordToggle = document.getElementById("passwordToggle");

const userIdInput = document.getElementById("userId");

const studentButton = document.getElementById("studentButton");

const teacherButton = document.getElementById("teacherButton");

const portalStatus = document.getElementById("portalStatus");

const portalName = document.getElementById("portalName");

const statusIcon = document.getElementById("statusIcon");

const idLabel = document.getElementById("idLabel");

const passwordLabel = document.getElementById("passwordLabel");

const idError = document.getElementById("idError");

const passwordError = document.getElementById("passwordError");

const loginMessage = document.getElementById("loginMessage");

const loginCard = document.querySelector(".login-card");
const loginStyleToggle = document.getElementById("loginStyleToggle");

/* Toggle the login card between the original liquid-glass style and
   the solid BCC theme. This affects only the login card. */
loginStyleToggle?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();

    const solid = loginCard.classList.toggle("solid-mode");
    loginStyleToggle.setAttribute("aria-pressed", String(solid));
    loginStyleToggle.setAttribute("aria-label", solid ? "Switch to liquid glass login card" : "Switch to solid login card");
    loginStyleToggle.setAttribute("title", solid ? "Switch to liquid glass" : "Switch to solid card");
});

/* =========================================================
   PORTAL STATE
   ========================================================= */

let currentPortal = "student";

/* =========================================================
   PORTAL DATA
   ========================================================= */

const portalData = {
    student: {
        name: "Student Portal",
        idLabel: "Student ID",
        passwordLabel: "Password",
        idPlaceholder: "Enter Student ID",
        passwordPlaceholder: "Enter Student Password"
    },
    teacher: {
        name: "Teacher Portal",
        idLabel: "Teacher ID",
        passwordLabel: "Password",
        idPlaceholder: "Enter Teacher ID",
        passwordPlaceholder: "Enter Teacher Password"
    }
};

/* =========================================================
   SWITCH PORTAL
   ========================================================= */

function switchPortal(portal) {
    currentPortal = portal;

    const data = portalData[portal];

    /* -----------------------------------------
       Buttons
       ----------------------------------------- */

    studentButton.classList.remove("active");

    teacherButton.classList.remove("active");

    if (portal === "student") {
        studentButton.classList.add("active");

        loginCard.classList.remove("teacher-mode");
    } else {
        teacherButton.classList.add("active");

        loginCard.classList.add("teacher-mode");
    }

    /* -----------------------------------------
       Portal status
       ----------------------------------------- */

    portalName.textContent = data.name;

    /* -----------------------------------------
       Labels
       ----------------------------------------- */

    idLabel.textContent = data.idLabel;

    passwordLabel.textContent = data.passwordLabel;

    /* -----------------------------------------
       Placeholders
       ----------------------------------------- */

    userIdInput.placeholder = data.idPlaceholder;

    passwordInput.placeholder = data.passwordPlaceholder;

    /* -----------------------------------------
       Clear previous errors
       ----------------------------------------- */

    clearErrors();

    loginMessage.textContent = "";

    loginMessage.className = "login-message";

    /* -----------------------------------------
       Status animation
       ----------------------------------------- */

    portalStatus.style.transform = "scale(0.97)";

    setTimeout(
        () => {
            portalStatus.style.transform = "scale(1)";
        },
        120
    );
}

/* =========================================================
   STUDENT PORTAL
   ========================================================= */

studentButton.addEventListener("click", function () {
    switchPortal("student");
});

/* =========================================================
   TEACHER PORTAL
   ========================================================= */

teacherButton.addEventListener("click", function () {
    switchPortal("teacher");
});

/* =========================================================
   SHOW / HIDE PASSWORD
   ========================================================= */

passwordToggle.addEventListener("click", function () {
    if (passwordInput.type === "password") {
        passwordInput.type = "text";

        this.innerHTML = '<i class="fa-regular fa-eye-slash"></i>';

        this.setAttribute("aria-label", "Hide password");
    } else {
        passwordInput.type = "password";

        this.innerHTML = '<i class="fa-regular fa-eye"></i>';

        this.setAttribute("aria-label", "Show password");
    }
});

/* =========================================================
   VALIDATION
   ========================================================= */

function validateForm() {
    let valid = true;

    clearErrors();

    /* -----------------------------------------
       ID
       ----------------------------------------- */

    if (userIdInput.value.trim() === "") {
        idError.textContent = `Please enter your ${currentPortal} ID.`;

        userIdInput.classList.add("invalid");

        valid = false;
    }

    /* -----------------------------------------
       Password
       ----------------------------------------- */

    if (passwordInput.value.trim() === "") {
        passwordError.textContent = "Please enter your password.";

        passwordInput.classList.add("invalid");

        valid = false;
    }

    return valid;
}

/* =========================================================
   CLEAR ERRORS
   ========================================================= */

function clearErrors() {
    idError.textContent = "";

    passwordError.textContent = "";

    userIdInput.classList.remove("invalid");

    passwordInput.classList.remove("invalid");
}

loginForm.addEventListener("submit", function (event) {
    event.preventDefault();
    if (loginButton.disabled) return;

    loginMessage.textContent = "";

    loginMessage.className = "login-message";

    /* -------------------------------------
           Validate
           ------------------------------------- */

    if (!validateForm()) {
        return;
    }

    /* -------------------------------------
           Loading
           ------------------------------------- */

    loginButton.classList.add("loading");

    loginButton.disabled = true;
    loginButton.setAttribute("aria-busy", "true");
    loginButton.querySelector(".button-text").textContent = "Signing in…";
    loginMessage.textContent = "Signing in…";

    // Real sign-in (defined in js/pages/guest-content.js). Everything above and below this block is the original code.
    // The message shown is the one the sign-in code chose for the REAL failure. The Internet message appears only when the browser is offline
    // or the sign-in code itself reports a connectivity failure; it is no longer the default for every error.
    var restoreButton = function () {
        loginButton.classList.remove("loading");
        loginButton.disabled = false;
        loginButton.removeAttribute("aria-busy");
        loginButton.querySelector(".button-text").textContent = "Continue";
    };
    var settled = false;
    // Last-resort watchdog: the sign-in code has its own time limits (about a minute at most); this only guarantees the button comes back.
    var watchdog = setTimeout(function () {
        if (settled) return;
        settled = true;
        loginMessage.textContent = "The server took too long to answer. Please try again.";
        loginMessage.classList.add("error");
        restoreButton();
    }, 90000);
    var waitForLogin = function () {
        // js/pages/guest-content.js is a module and may still be loading when someone presses Continue very quickly.
        return new Promise(function (resolve, reject) {
            var waited = 0;
            (function check() {
                if (window.bccDoLogin) return resolve();
                if (waited >= 10000) return reject(new Error(navigator.onLine === false ? "No Sufficient Internet, Try Again...." : "Sign-in is still loading. Please wait a moment and try again."));
                waited += 150;
                setTimeout(check, 150);
            })();
        });
    };
    waitForLogin()
        .then(function () {
            return window.bccDoLogin(currentPortal, userIdInput.value.trim(), passwordInput.value);
        })
        .then(function () {
            if (settled) return;
            settled = true;
            clearTimeout(watchdog);
            loginMessage.textContent = "Login successful! Redirecting...";
            loginMessage.classList.add("success");
        })
        .catch(function (err) {
            if (settled) return;
            settled = true;
            clearTimeout(watchdog);
            loginMessage.textContent = navigator.onLine === false
                ? "No Sufficient Internet, Try Again...."
                : (err && err.message) || "Sign-in failed. Please try again.";
            loginMessage.classList.add("error");
            restoreButton();
            if (loginModal.classList.contains("open") && document.activeElement === document.body) loginButton.focus();
        });
});

/* =========================================================
   CLEAR ERROR WHILE TYPING
   ========================================================= */

userIdInput.addEventListener("input", function () {
    this.classList.remove("invalid");

    idError.textContent = "";
});

passwordInput.addEventListener("input", function () {
    this.classList.remove("invalid");

    passwordError.textContent = "";
});

/* =========================================================
   INITIAL STATE
   ========================================================= */

switchPortal("student");

/* =========================================================
   LOGIN MODAL BEHAVIOR
   ========================================================= */

const loginModal = document.getElementById("loginModal");
const loginModalPosition = document.getElementById("loginModalPosition");
const loginModalTriggers = document.querySelectorAll('[data-open-login="true"]');
const loginBackground = document.querySelectorAll('body > header, body > main, body > .public-sections, body > footer');
let loginReturnFocus;
window.addEventListener("pageshow", event => {
    if (!event.persisted) return;
    loginButton.classList.remove("loading");
    loginButton.disabled = false;
    loginButton.removeAttribute("aria-busy");
    loginButton.querySelector(".button-text").textContent = "Continue";
    loginMessage.textContent = "";
});

function openLoginModal(event) {
    event?.preventDefault();
    if (loginModal.classList.contains("open")) return;
    loginReturnFocus = event?.currentTarget || document.activeElement;
    loginBackground.forEach(element => { element.inert = true; });
    loginModal.classList.add("open");
    loginModal.setAttribute("aria-hidden", "false");
    document.body.classList.add("login-modal-open");

    // Always open in the exact center unless the user has already dragged it.
    if (!loginModalPosition.dataset.moved) {
        loginModalPosition.style.left = "50%";
        loginModalPosition.style.top = "50%";
        loginModalPosition.style.transform = "translate(-50%, -50%)";
    }
    loginModalPosition.focus({ preventScroll: true });
}

function closeLoginModal() {
    loginModal.classList.remove("open");
    loginModal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("login-modal-open");
    loginBackground.forEach(element => { element.inert = false; });
    loginReturnFocus?.focus();
}

loginModalTriggers.forEach((button) => {
    button.addEventListener("click", openLoginModal);
});

if (location.hash === "#login" || location.hash === "#login-modal") history.replaceState(null, "", location.pathname + location.search);
document.addEventListener("keydown", event => {
    if (!loginModal.classList.contains("open")) return;
    if (event.key === "Escape") closeLoginModal();
    if (event.key !== "Tab") return;
    const focusable = [...loginModal.querySelectorAll("button:not(:disabled), input:not(:disabled)")];
    const edge = event.shiftKey ? focusable[0] : focusable.at(-1);
    if (document.activeElement === edge || !focusable.includes(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? focusable.at(-1) : focusable[0]).focus();
    }
});
loginModal?.addEventListener("click", (event) => {
    if (event.target === loginModal) closeLoginModal();
});

/* ---------------------------------------------------------
   DRAG THE LOGIN CARD AROUND THE SCREEN
   --------------------------------------------------------- */
let dragState = null;

loginModalPosition?.addEventListener("pointerdown", (event) => {
    if (event.button !== undefined && event.button !== 0) return;

    const interactive = event.target.closest("input, textarea, select, button, a, label");
    if (interactive) return;

    const rect = loginModalPosition.getBoundingClientRect();
    dragState = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startLeft: rect.left,
        startTop: rect.top,
        width: rect.width,
        height: rect.height
    };

    loginModalPosition.setPointerCapture?.(event.pointerId);
    loginModal.classList.add("dragging");
    event.preventDefault();
});

loginModalPosition?.addEventListener("pointermove", (event) => {
    if (!dragState || event.pointerId !== dragState.pointerId) return;

    const dx = event.clientX - dragState.startX;
    const dy = event.clientY - dragState.startY;

    const margin = 8;
    const maxLeft = window.innerWidth - dragState.width - margin;
    const maxTop = window.innerHeight - dragState.height - margin;

    const left = Math.min(Math.max(margin, dragState.startLeft + dx), Math.max(margin, maxLeft));
    const top = Math.min(Math.max(margin, dragState.startTop + dy), Math.max(margin, maxTop));

    loginModalPosition.style.left = `${left}px`;
    loginModalPosition.style.top = `${top}px`;
    loginModalPosition.style.transform = "none";
    loginModalPosition.dataset.moved = "true";
});

function finishDrag(event) {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    loginModalPosition.releasePointerCapture?.(event.pointerId);
    dragState = null;
    loginModal.classList.remove("dragging");
}

loginModalPosition?.addEventListener("pointerup", finishDrag);
loginModalPosition?.addEventListener("pointercancel", finishDrag);

// If the viewport changes, keep a dragged card inside the visible screen.
window.addEventListener("resize", () => {
    if (!loginModal?.classList.contains("open") || !loginModalPosition?.dataset.moved) return;

    const rect = loginModalPosition.getBoundingClientRect();
    const margin = 8;
    const left = Math.min(Math.max(margin, rect.left), Math.max(margin, window.innerWidth - rect.width - margin));
    const top = Math.min(Math.max(margin, rect.top), Math.max(margin, window.innerHeight - rect.height - margin));

    loginModalPosition.style.left = `${left}px`;
    loginModalPosition.style.top = `${top}px`;
    loginModalPosition.style.transform = "none";
});

/* =========================================================
   PUBLIC SECTION NAVIGATION + RESULTS
   ========================================================= */
const publicSections = [...document.querySelectorAll('.public-section[id]')];
const publicNavLinks = [...document.querySelectorAll('.main-nav a')];
function setPublicActive(id) {
    publicNavLinks.forEach(link => link.classList.toggle('active', link.getAttribute('href') === '#' + id));
}
publicNavLinks.forEach(link => {
    link.addEventListener('click', function (e) {
        const id = this.getAttribute('href');
        if (!id?.startsWith('#') || id === '#login-modal') return;
        const target = document.querySelector(id);
        if (target) {
            e.preventDefault();
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
            setPublicActive(target.id);
        }
        menu?.classList.remove('open');
        toggle?.setAttribute('aria-expanded', 'false');
    });
});
/* Scroll-spy: the active nav link follows the section that is under the header line.
   (The old IntersectionObserver could never fire for tall sections such as Events.) */
const spyTargets = ['home', ...publicSections.map(s => s.id)].map(id => document.getElementById(id)).filter(Boolean);
let spyLock = 0; // while a nav click is smooth-scrolling, keep the clicked link active
function updateSpy() {
    if (Date.now() < spyLock) return;
    const header = document.querySelector('.site-header');
    const line = (header ? header.offsetHeight : 70) + window.innerHeight * 0.3;
    let current = spyTargets[0];
    spyTargets.forEach(t => {
        if (t.getBoundingClientRect().top <= line) current = t;
    });
    // at the very bottom of the page the last section (Contact) is always the active one
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = spyTargets[spyTargets.length - 1];
    if (current) setPublicActive(current.id);
}
let spyTick = false;
window.addEventListener('scroll', () => {
    if (spyTick) return;
    spyTick = true;
    requestAnimationFrame(() => {
        spyTick = false;
        updateSpy();
    });
}, { passive: true });
window.addEventListener('resize', updateSpy);
publicNavLinks.forEach(link => link.addEventListener('click', () => {
    spyLock = Date.now() + 900;
    setTimeout(updateSpy, 950);
}));
updateSpy();

function renderToppers(id, records) {
    const target = document.getElementById(id);
    if (!target) return;
    const text = (tag, className, value) => {
        const element = document.createElement(tag);
        element.className = className;
        element.textContent = value ?? '';
        return element;
    };
    if (!records.length) {
        target.replaceChildren(text('p', 'topper-empty', 'No results to display.'));
        return;
    }
    const cards = records.map((record, index) => {
        const article = document.createElement('article');
        article.className = 'topper-card';
        article.append(text('span', 'rank-badge', '#' + (index + 1)));
        if (record.photo_path) {
            try {
                const url = new URL(record.photo_path, location.href);
                if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) {
                    const photo = document.createElement('div');
                    photo.className = 'topper-photo';
                    const image = document.createElement('img');
                    image.alt = '';
                    image.loading = 'lazy';
                    image.src = url.href;
                    photo.append(image);
                    article.append(photo);
                }
            } catch { /* An unreadable photo URL leaves the result card text-only. */ }
        }
        article.append(text('h4', '', record.name), text('div', 'score', String(record.marks) + ' / 500'));
        if (record.batch_year) article.append(text('div', 'batch', 'Batch ' + record.batch_year));
        if (record.school_note) article.append(text('div', 'topper-extra', record.school_note));
        return article;
    });
    target.replaceChildren(...cards);
}
window.bccToppersFallback = function () {
    for (const id of ['matricToppers', 'interToppers']) {
        const target = document.getElementById(id);
        if (target) target.textContent = 'Results are temporarily unavailable.';
    }
};
window.bccToppersTimer = setTimeout(window.bccToppersFallback, 4000);
