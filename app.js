
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const $ = (s) => document.querySelector(s);
const money = (n) =>
  (Number(n) || 0).toLocaleString("ar-EG") + " ج.م";

const configured =
  SUPABASE_URL.startsWith("https://") &&
  SUPABASE_ANON_KEY &&
  !SUPABASE_ANON_KEY.startsWith("PASTE_");

let sb = null;
let profile = null;
let currentPage = "home";
let loadingUserId = null;

const titles = {
  home: "لوحة التحكم",
  inventory: "إدارة المخزون",
  production: "أوامر الإنتاج",
  finance: "الحسابات والخزنة",
  sales: "المبيعات",
  staff: "فريق العمل",
  reports: "التقارير",
  settings: "الإعدادات"
};

if (configured) {
  sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  $("#connection").textContent = "قاعدة البيانات جاهزة";
  $("#connection").className = "status ok";
} else {
  $("#connection").textContent = "إعداد الاتصال مطلوب";
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function canWrite() {
  return ["ceo", "production_manager"].includes(profile?.role);
}

function isCEO() {
  return profile?.role === "ceo";
}

function roleName(role) {
  return ({
    ceo: "المدير التنفيذي",
    production_manager: "مدير الإنتاج",
    worker: "عامل"
  })[role] || "غير محدد";
}

function showError(title, error) {
  console.error(title, error);
  alert(
    title + "\n\n" +
    "Code: " + (error?.code || "غير متاح") + "\n" +
    "Message: " + (error?.message || String(error)) + "\n" +
    "Details: " + (error?.details || "—") + "\n" +
    "Hint: " + (error?.hint || "—")
  );
}

function showApp() {
  $("#auth").classList.add("hidden");
  $("#app").classList.remove("hidden");
  $("#bottom").classList.remove("hidden");
  $("#logout").classList.remove("hidden");

  $("#userLine").textContent =
    `${profile.full_name || profile.email || "مستخدم"} • ${roleName(profile.role)}`;

  page("home");
}

function hideApp() {
  profile = null;
  $("#app").classList.add("hidden");
  $("#bottom").classList.add("hidden");
  $("#auth").classList.remove("hidden");
  $("#logout").classList.add("hidden");
}

function page(p) {
  currentPage = p;

  document.querySelectorAll("[data-page]").forEach((button) => {
    button.classList.toggle("active", button.dataset.page === p);
  });

  $("#pageTitle").textContent = titles[p] || p;
  render(p);
}

document.querySelectorAll("[data-page]").forEach((button) => {
  button.addEventListener("click", () => page(button.dataset.page));
});

$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();

  if (!sb) {
    alert("بيانات الاتصال غير مضبوطة. راجع ملف config.js.");
    return;
  }

  const form = new FormData(e.target);
  const email = String(form.get("email") || "").trim();
  const password = String(form.get("password") || "");

  if (!email || !password) {
    alert("اكتب البريد الإلكتروني وكلمة المرور.");
    return;
  }

  const submitButton = e.target.querySelector('[type="submit"]');
  if (submitButton) submitButton.disabled = true;

  try {
    const { data, error } = await sb.auth.signInWithPassword({
      email,
      password
    });

    if (error) {
      showError("تعذر تسجيل الدخول", error);
      return;
    }

    await loadProfile(data.user);
  } catch (error) {
    showError("حدث خطأ أثناء تسجيل الدخول", error);
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
});

$("#logout").onclick = async () => {
  if (sb) {
    const { error } = await sb.auth.signOut();
    if (error) {
      showError("تعذر تسجيل الخروج", error);
      return;
    }
  }

  hideApp();
};

async function loadProfile(user) {
  if (!user?.id || !sb) return;
  if (loadingUserId === user.id) return;

  loadingUserId = user.id;

  try {
    const { data, error } = await sb
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();

    if (error) {
      showError("فشل تحميل ملف المستخدم من قاعدة البيانات", error);
      return;
    }

    if (!data) {
      alert(
        "تم تسجيل الدخول، لكن لا يوجد ملف شخصي مرتبط بالحساب.\n" +
        "تأكد من وجود سجل في جدول profiles بنفس معرف حساب Auth."
      );
      return;
    }

    if (!data.active) {
      alert("هذا الحساب موقوف حاليًا. تواصل مع المدير التنفيذي.");
      await sb.auth.signOut();
      return;
    }

    profile = {
      ...data,
      email: user.email
    };

    showApp();
  } catch (error) {
    showError("حدث خطأ غير متوقع أثناء تحميل الحساب", error);
  } finally {
    loadingUserId = null;
  }
}

async function rows(table, order = "created_at") {
  const { data, error } = await sb
    .from(table)
    .select("*")
    .order(order, { ascending: false });

  if (error) throw error;
  return data || [];
}

async function insert(table, record) {
  const { error } = await sb.from(table).insert(record);
  if (error) throw error;
}

function metric(label, value, note = "") {
  return `
    <div class="card">
      <div class="muted">${esc(label)}</div>
      <div class="metric">${value}</div>
      <div class="muted">${esc(note)}</div>
    </div>
  `;
}

function list(items, renderItem, emptyMessage) {
  return items.length
    ? `<div class="list">${items.map(renderItem).join("")}</div>`
    : `<div class="empty">${esc(emptyMessage)}</div>`;
}

async function render(p) {
  const view = $("#view");
  view.innerHTML = '<div class="empty">جاري تحميل البيانات...</div>';

  try {
    if (!profile) return;

    // لوحة التحكم
    if (p === "home") {
      const [inventory, production] = await Promise.all([
        rows("inventory"),
        rows("production_orders")
      ]);

      const stock = inventory.reduce(
        (sum, item) => sum + Number(item.quantity), 0
      );

      let financialMetrics = "";

      if (canWrite()) {
        const [sales, finance] = await Promise.all([
          rows("sales"),
          rows("finance_entries")
        ]);

        const revenue = sales.reduce(
          (sum, item) => sum + Number(item.total), 0
        );

        const expenses = finance
          .filter((item) => item.entry_type === "expense")
          .reduce((sum, item) => sum + Number(item.amount), 0);

        financialMetrics = `
          ${metric("إجمالي المبيعات", money(revenue))}
          ${metric("المصروفات", money(expenses))}
        `;
      }

      view.innerHTML = `
        <div class="grid">
          ${metric("وحدات المخزون", stock)}
          ${metric("أصناف المخزون", inventory.length)}
          ${metric("أوامر الإنتاج", production.length)}
          ${financialMetrics}
        </div>

        <h3 class="section">إجراءات سريعة</h3>
        <div class="actions">
          <button class="btn" onclick="document.querySelector('[data-page=inventory]').click()">إدارة المخزون</button>
          <button class="btn secondary" onclick="document.querySelector('[data-page=production]').click()">أوامر الإنتاج</button>
        </div>
      `;

      return;
    }

    // المخزون
    if (p === "inventory") {
      const items = await rows("inventory");

      view.innerHTML = `
        ${canWrite() ? `
          <div class="card">
            <h3>إضافة صنف</h3>
            <form id="inventoryForm" class="formgrid">
              <div>
                <label>اسم الصنف</label>
                <input name="name" required>
              </div>
              <div>
                <label>التصنيف</label>
                <select name="category">
                  <option>خامة</option>
                  <option>منتج تام</option>
                  <option>مستلزمات</option>
                </select>
              </div>
              <div>
                <label>الكمية</label>
                <input name="quantity" type="number" step=".01" min="0" required>
              </div>
              <div>
                <label>الوحدة</label>
                <input name="unit" placeholder="متر / قطعة / كيلو">
              </div>
              <div>
                <label>تكلفة الوحدة</label>
                <input name="unit_cost" type="number" min="0" step=".01" value="0">
              </div>
              <div>
                <label>حد إعادة الطلب</label>
                <input name="reorder_level" type="number" min="0" value="0">
              </div>
              <div class="full">
                <button class="btn">حفظ الصنف</button>
              </div>
            </form>
          </div>
        ` : ""}

        <h3 class="section">الأصناف الحالية</h3>

        ${list(items, (item) => `
          <div class="item row">
            <div>
              <strong>${esc(item.name)}</strong>
              <small>
                ${esc(item.category)} •
                ${item.quantity} ${esc(item.unit || "")}
                ${Number(item.quantity) <= Number(item.reorder_level)
                  ? " • ⚠️ وصل لحد إعادة الطلب" : ""}
              </small>
            </div>
            <b>${money(item.unit_cost)}</b>
          </div>
        `, "لا توجد أصناف مسجلة")}
      `;

      $("#inventoryForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();

        const button = e.target.querySelector("button");
        button.disabled = true;

        const d = Object.fromEntries(new FormData(e.target));
        d.quantity = Number(d.quantity);
        d.unit_cost = Number(d.unit_cost || 0);
        d.reorder_level = Number(d.reorder_level || 0);
        d.created_by = profile.id;

        try {
          await insert("inventory", d);
          alert("تم حفظ الصنف بنجاح.");
          render(p);
        } catch (error) {
          showError("تعذر حفظ الصنف", error);
          button.disabled = false;
        }
      });

      return;
    }

    // الإنتاج
    if (p === "production") {
      const orders = await rows("production_orders");

      const statusNames = {
        pending: "قيد الانتظار",
        cutting: "قص",
        sewing: "خياطة",
        finishing: "تشطيب",
        qc: "مراجعة جودة",
        completed: "مكتمل",
        cancelled: "ملغي"
      };

      view.innerHTML = `
        ${canWrite() ? `
          <div class="card">
            <h3>إنشاء أمر إنتاج</h3>
            <form id="productionForm" class="formgrid">
              <div>
                <label>الموديل</label>
                <select name="model">
                  <option>Hoodie</option>
                  <option>Bomber</option>
                  <option>Zip-up</option>
                  <option>Varsity</option>
                  <option>Puffer</option>
                </select>
              </div>
              <div>
                <label>الكمية</label>
                <input name="quantity" type="number" min="1" required>
              </div>
              <div>
                <label>المقاسات</label>
                <input name="sizes" placeholder="S / M / L / XL">
              </div>
              <div>
                <label>موعد التسليم</label>
                <input name="due_date" type="date">
              </div>
              <div class="full">
                <label>ملاحظات</label>
                <textarea name="notes"></textarea>
              </div>
              <div class="full">
                <button class="btn">إنشاء أمر الإنتاج</button>
              </div>
            </form>
          </div>
        ` : ""}

        <h3 class="section">أوامر الإنتاج</h3>

        ${list(orders, (order) => `
          <div class="item">
            <div class="row">
              <strong>${esc(order.model)}</strong>
              <span class="status">${esc(statusNames[order.status] || order.status)}</span>
            </div>

            <small>
              الكمية: ${order.quantity} •
              المقاسات: ${esc(order.sizes || "—")} •
              التسليم: ${esc(order.due_date || "غير محدد")}
            </small>

            ${canWrite() ? `
              <div style="margin-top:10px">
                <select data-status="${esc(order.id)}">
                  ${Object.entries(statusNames).map(([value, label]) => `
                    <option value="${value}" ${value === order.status ? "selected" : ""}>
                      ${label}
                    </option>
                  `).join("")}
                </select>
              </div>
            ` : ""}
          </div>
        `, "لا توجد أوامر إنتاج")}
      `;

      $("#productionForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();

        const button = e.target.querySelector("button");
        button.disabled = true;

        const d = Object.fromEntries(new FormData(e.target));
        d.quantity = Number(d.quantity);
        d.created_by = profile.id;

        try {
          await insert("production_orders", d);
          alert("تم إنشاء أمر الإنتاج.");
          render(p);
        } catch (error) {
          showError("تعذر إنشاء أمر الإنتاج", error);
          button.disabled = false;
        }
      });

      view.querySelectorAll("[data-status]").forEach((select) => {
        select.onchange = async () => {
          const { error } = await sb
            .from("production_orders")
            .update({ status: select.value })
            .eq("id", select.dataset.status);

          if (error) {
            showError("تعذر تحديث حالة الإنتاج", error);
          } else {
            render(p);
          }
        };
      });

      return;
    }

    // الحسابات والخزنة
    if (p === "finance") {
      if (!canWrite()) {
        view.innerHTML = '<div class="empty">عرض الحسابات متاح للإدارة فقط.</div>';
        return;
      }

      const entries = await rows("finance_entries");

      const expenses = entries
        .filter((x) => x.entry_type === "expense")
        .reduce((sum, x) => sum + Number(x.amount), 0);

      const income = entries
        .filter((x) => x.entry_type === "income" || x.entry_type === "owner_injection")
        .reduce((sum, x) => sum + Number(x.amount), 0);

      view.innerHTML = `
        <div class="grid">
          ${metric("الإيرادات والإيداعات", money(income))}
          ${metric("المصروفات", money(expenses))}
          ${metric("صافي الحركات", money(income - expenses))}
          ${metric("عدد الحركات", entries.length)}
        </div>

        <div class="card" style="margin-top:14px">
          <h3>تسجيل حركة مالية</h3>
          <form id="financeForm" class="formgrid">
            <div>
              <label>نوع الحركة</label>
              <select name="entry_type">
                <option value="expense">مصروف</option>
                <option value="income">إيداع / دخل</option>
                <option value="owner_injection">ضخ رأس مال</option>
              </select>
            </div>
            <div>
              <label>المبلغ</label>
              <input name="amount" type="number" min=".01" step=".01" required>
            </div>
            <div class="full">
              <label>البيان</label>
              <input name="description" required>
            </div>
            <div class="full">
              <label>التصنيف</label>
              <input name="category">
            </div>
            <div class="full">
              <button class="btn">تسجيل الحركة</button>
            </div>
          </form>
        </div>

        <h3 class="section">سجل الخزنة</h3>

        ${list(entries, (x) => `
          <div class="item row">
            <div>
              <strong>${esc(x.description)}</strong>
              <small>
                ${x.entry_type === "expense" ? "مصروف" : "دخل"}
                • ${new Date(x.created_at).toLocaleDateString("ar-EG")}
              </small>
            </div>
            <b>${money(x.amount)}</b>
          </div>
        `, "لا توجد حركات مالية")}
      `;

      $("#financeForm").addEventListener("submit", async (e) => {
        e.preventDefault();

        const button = e.target.querySelector("button");
        button.disabled = true;

        const d = Object.fromEntries(new FormData(e.target));
        d.amount = Number(d.amount);
        d.created_by = profile.id;

        try {
          await insert("finance_entries", d);
          alert("تم تسجيل الحركة المالية.");
          render(p);
        } catch (error) {
          showError("تعذر تسجيل الحركة المالية", error);
          button.disabled = false;
        }
      });

      return;
    }

    // المبيعات
    if (p === "sales") {
      if (!canWrite()) {
        view.innerHTML = '<div class="empty">عرض المبيعات متاح للإدارة فقط.</div>';
        return;
      }

      const sales = await rows("sales");

      view.innerHTML = `
        <div class="card">
          <h3>تسجيل عملية بيع</h3>
          <form id="salesForm" class="formgrid">
            <div>
              <label>المنتج</label>
              <select name="product">
                <option>Hoodie</option>
                <option>Bomber</option>
                <option>Zip-up</option>
                <option>Varsity</option>
                <option>Puffer</option>
              </select>
            </div>
            <div>
              <label>الكمية</label>
              <input name="quantity" type="number" min="1" required>
            </div>
            <div>
              <label>سعر الوحدة</label>
              <input name="unit_price" type="number" min=".01" step=".01" required>
            </div>
            <div>
              <label>اسم العميل</label>
              <input name="customer_name">
            </div>
            <div>
              <label>طريقة الدفع</label>
              <select name="payment_method">
                <option value="cash">نقدي</option>
                <option value="card">بطاقة</option>
                <option value="transfer">تحويل</option>
              </select>
            </div>
            <div class="full">
              <button class="btn">حفظ البيع</button>
            </div>
          </form>
        </div>

        <h3 class="section">المبيعات</h3>

        ${list(sales, (x) => `
          <div class="item row">
            <div>
              <strong>${esc(x.product)} × ${x.quantity}</strong>
              <small>${esc(x.customer_name || "عميل نقدي")}</small>
            </div>
            <b class="gold">${money(x.total)}</b>
          </div>
        `, "لا توجد مبيعات")}
      `;

      $("#salesForm").addEventListener("submit", async (e) => {
        e.preventDefault();

        const button = e.target.querySelector("button");
        button.disabled = true;

        const d = Object.fromEntries(new FormData(e.target));
        d.quantity = Number(d.quantity);
        d.unit_price = Number(d.unit_price);
        d.total = d.quantity * d.unit_price;
        d.created_by = profile.id;

        try {
          await insert("sales", d);
          alert("تم تسجيل عملية البيع.");
          render(p);
        } catch (error) {
          showError("تعذر تسجيل عملية البيع", error);
          button.disabled = false;
        }
      });

      return;
    }

    // فريق العمل
    if (p === "staff") {
      if (!isCEO()) {
        view.innerHTML = '<div class="empty">عرض بيانات الفريق متاح للمدير التنفيذي فقط.</div>';
        return;
      }

      const team = await rows("profiles");

      view.innerHTML = `
        <h3 class="section">حسابات الفريق</h3>

        ${list(team, (x) => `
          <div class="item row">
            <div>
              <strong>${esc(x.full_name || "بدون اسم")}</strong>
              <small>${esc(x.email || "")} • ${roleName(x.role)}</small>
            </div>
            <span class="status">${x.active ? "نشط" : "موقوف"}</span>
          </div>
        `, "لا يوجد مستخدمون")}
      `;

      return;
    }

    // التقارير
    if (p === "reports") {
      const [inventory, production] = await Promise.all([
        rows("inventory"),
        rows("production_orders")
      ]);

      const low = inventory.filter(
        (x) => Number(x.quantity) <= Number(x.reorder_level)
      );

      let salesMetric = "";

      if (canWrite()) {
        const sales = await rows("sales");
        const revenue = sales.reduce(
          (sum, x) => sum + Number(x.total), 0
        );
        salesMetric = metric("قيمة المبيعات", money(revenue));
      }

      view.innerHTML = `
        <div class="grid">
          ${metric("أصناف وصلت حد الطلب", low.length)}
          ${metric("إنتاج مكتمل", production.filter(x => x.status === "completed").length)}
          ${metric("إنتاج قيد التنفيذ", production.filter(x => !["completed", "cancelled"].includes(x.status)).length)}
          ${salesMetric}
        </div>

        <h3 class="section">تنبيهات المخزون</h3>

        ${list(low, (x) => `
          <div class="item">
            <strong>${esc(x.name)}</strong>
            <small>المتاح ${x.quantity} ${esc(x.unit || "")}</small>
          </div>
        `, "لا توجد تنبيهات مخزون حاليًا")}
      `;

      return;
    }

    // الإعدادات
    if (p === "settings") {
      view.innerHTML = `
        <div class="card">
          <h3>بيانات المصنع</h3>
          <p class="muted">نظام إدارة مصنع DeYalo</p>
          <p class="muted">الدور الحالي: <b class="gold">${roleName(profile.role)}</b></p>
          <p class="muted">المستخدم: ${esc(profile.email || "")}</p>
          <button class="btn secondary" id="reload">تحديث البيانات</button>
        </div>
      `;

      $("#reload").onclick = () => render(p);
      return;
    }

  } catch (error) {
    console.error("Render error:", error);

    view.innerHTML = `
      <div class="empty">
        حدث خطأ أثناء تحميل البيانات:
        <br>
        ${esc(error.message || error)}
        <br>
        راجع صلاحيات قاعدة البيانات.
      </div>
    `;
  }
}

// استعادة الجلسة ومتابعة تسجيل الدخول
if (sb) {
  sb.auth.getSession().then(async ({ data, error }) => {
    if (error) {
      showError("تعذر استعادة جلسة الدخول", error);
      return;
    }

    if (data.session?.user) {
      await loadProfile(data.session.user);
    }
  });

  sb.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") {
      hideApp();
      return;
    }

    if (
      session?.user &&
      !profile &&
      loadingUserId !== session.user.id
    ) {
      setTimeout(() => loadProfile(session.user), 0);
    }
  });
}

// تشغيل Service Worker
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./sw.js")
      .catch((error) => console.error("Service Worker:", error));
  });
}
