
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const $ = s => document.querySelector(s);
const money = n => (Number(n) || 0).toLocaleString("ar-EG") + " ج.م";
const configured = SUPABASE_URL.startsWith("https://") && !SUPABASE_ANON_KEY.startsWith("PASTE_");

let sb = null, profile = null, currentPage = "home";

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

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function canWrite() {
  return ["ceo", "production_manager"].includes(profile?.role);
}

function isCEO() {
  return profile?.role === "ceo";
}

function roleName(r) {
  return ({
    ceo: "المدير التنفيذي",
    production_manager: "مدير الإنتاج",
    worker: "عامل"
  })[r] || r || "غير محدد";
}

function showApp() {
  $("#auth").classList.add("hidden");
  $("#app").classList.remove("hidden");
  $("#bottom").classList.remove("hidden");
  $("#logout").classList.remove("hidden");
  $("#userLine").textContent =
    `${profile?.full_name || profile?.email || "مستخدم"} • ${roleName(profile?.role)}`;
  page("home");
}

function page(p) {
  currentPage = p;
  document.querySelectorAll("[data-page]").forEach(b =>
    b.classList.toggle("active", b.dataset.page === p)
  );
  $("#pageTitle").textContent = titles[p] || p;
  render(p);
}

document.querySelectorAll("[data-page]").forEach(b =>
  b.addEventListener("click", () => page(b.dataset.page))
);

$("#loginForm").addEventListener("submit", async e => {
  e.preventDefault();

  if (!sb) {
    alert("بيانات الاتصال غير مضبوطة. راجع config.js وREADME.");
    return;
  }

  const f = new FormData(e.target);
  const { data, error } = await sb.auth.signInWithPassword({
    email: f.get("email"),
    password: f.get("password")
  });

  if (error) {
    alert("تعذر تسجيل الدخول: " + error.message);
    return;
  }

  await loadProfile(data.user);
});

$("#logout").onclick = async () => {
  await sb?.auth.signOut();
  profile = null;
  $("#app").classList.add("hidden");
  $("#bottom").classList.add("hidden");
  $("#auth").classList.remove("hidden");
  $("#logout").classList.add("hidden");
};

async function loadProfile(user) {
  const { data, error } = await sb
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  if (error) {
    alert("الحساب موجود لكن لم يتم العثور على ملف المستخدم. راجع تعليمات إنشاء CEO في README.");
    return;
  }

  profile = { ...data, email: user.email };
  showApp();
}

async function rows(table, order = "created_at") {
  const { data, error } = await sb
    .from(table)
    .select("*")
    .order(order, { ascending: false });

  if (error) throw error;
  return data || [];
}

async function insert(table, obj) {
  const { error } = await sb.from(table).insert(obj);
  if (error) throw error;
}

function metric(a, b, c = "") {
  return `<div class="card">
    <div class="muted">${a}</div>
    <div class="metric">${b}</div>
    <div class="muted">${c}</div>
  </div>`;
}

function list(items, fn, empty) {
  return items.length
    ? `<div class="list">${items.map(fn).join("")}</div>`
    : `<div class="empty">${empty}</div>`;
}

async function render(p) {
  const v = $("#view");
  v.innerHTML = '<div class="empty">جاري تحميل البيانات...</div>';

  try {

    if (p === "home") {
      const [inv, prod, sales, moves] = await Promise.all([
        rows("inventory"),
        rows("production_orders"),
        rows("sales"),
        rows("finance_entries")
      ]);

      const stock = inv.reduce((s, x) => s + Number(x.quantity), 0);
      const rev = sales.reduce((s, x) => s + Number(x.total), 0);
      const exp = moves
        .filter(x => x.entry_type === "expense")
        .reduce((s, x) => s + Number(x.amount), 0);

      v.innerHTML = `
        <div class="grid">
          ${metric("رأس المال المسجل", money(70000), "رأس المال الابتدائي")}
          ${metric("إجمالي المبيعات", money(rev))}
          ${metric("المصروفات", money(exp))}
          ${metric("وحدات المخزون", stock)}
        </div>
        <h3 class="section">ملخص التشغيل</h3>
        <div class="grid">
          ${metric("أصناف المخزون", inv.length)}
          ${metric("أوامر الإنتاج", prod.length)}
          ${metric("عمليات البيع", sales.length)}
          ${metric("حركات الخزنة", moves.length)}
        </div>
        <h3 class="section">إجراءات سريعة</h3>
        <div class="actions">
          <button class="btn" onclick="document.querySelector('[data-page=inventory]').click()">إضافة مخزون</button>
          <button class="btn secondary" onclick="document.querySelector('[data-page=production]').click()">أمر إنتاج</button>
          <button class="btn secondary" onclick="document.querySelector('[data-page=finance]').click()">تسجيل مصروف</button>
        </div>`;
    }

    if (p === "inventory") {
      const a = await rows("inventory");

      v.innerHTML = `
        ${canWrite() ? `
          <div class="card">
            <h3>إضافة صنف</h3>
            <form id="f" class="formgrid">
              <div><label>اسم الصنف</label><input name="name" required></div>
              <div><label>التصنيف</label>
                <select name="category">
                  <option>خامة</option><option>منتج تام</option><option>مستلزمات</option>
                </select>
              </div>
              <div><label>الكمية</label><input name="quantity" type="number" step=".01" min="0" required></div>
              <div><label>الوحدة</label><input name="unit" placeholder="متر / قطعة / كيلو"></div>
              <div class="full"><label>حد إعادة الطلب</label><input name="reorder_level" type="number" min="0" value="0"></div>
              <div class="full"><button class="btn">حفظ الصنف</button></div>
            </form>
          </div>` : ""}
        <h3 class="section">الأصناف الحالية</h3>
        ${list(a, x => `
          <div class="item row">
            <div>
              <strong>${esc(x.name)}</strong>
              <small>${esc(x.category)} • ${x.quantity} ${esc(x.unit || "")}
              ${Number(x.quantity) <= Number(x.reorder_level) ? " • ⚠️ وصل لحد إعادة الطلب" : ""}</small>
            </div>
            <b>${money(x.unit_cost || 0)}</b>
          </div>`, "لا توجد أصناف مسجلة")}`;

      $("#f")?.addEventListener("submit", async e => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.target));
        d.quantity = +d.quantity;
        d.reorder_level = +d.reorder_level;
        d.created_by = profile.id;

        try {
          await insert("inventory", d);
          render(p);
        } catch (x) {
          alert(x.message);
        }
      });
    }

    if (p === "production") {
      const a = await rows("production_orders");

      v.innerHTML = `
        ${canWrite() ? `
          <div class="card">
            <h3>إنشاء أمر إنتاج</h3>
            <form id="f" class="formgrid">
              <div><label>الموديل</label>
                <select name="model">
                  <option>Hoodie</option><option>Bomber</option>
                  <option>Zip-up</option><option>Varsity</option><option>Puffer</option>
                </select>
              </div>
              <div><label>الكمية</label><input name="quantity" type="number" min="1" required></div>
              <div><label>المقاسات</label><input name="sizes" placeholder="S / M / L / XL"></div>
              <div><label>موعد التسليم</label><input name="due_date" type="date"></div>
              <div class="full"><label>ملاحظات</label><textarea name="notes"></textarea></div>
              <div class="full"><button class="btn">إنشاء أمر الإنتاج</button></div>
            </form>
          </div>` : ""}
        <h3 class="section">أوامر الإنتاج</h3>
        ${list(a, x => `
          <div class="item">
            <div class="row">
              <strong>${esc(x.model)}</strong>
              <span class="status">${esc(x.status)}</span>
            </div>
            <small>الكمية: ${x.quantity} • المقاسات: ${esc(x.sizes || "—")} • التسليم: ${esc(x.due_date || "غير محدد")}</small>
            ${canWrite() ? `
              <div style="margin-top:10px">
                <select data-status="${x.id}">
                  ${["pending","cutting","sewing","finishing","qc","completed","cancelled"].map(s =>
                    `<option value="${s}" ${s === x.status ? "selected" : ""}>
                      ${{pending:"قيد الانتظار",cutting:"قص",sewing:"خياطة",finishing:"تشطيب",qc:"مراجعة جودة",completed:"مكتمل",cancelled:"ملغي"}[s]}
                    </option>`
                  ).join("")}
                </select>
              </div>` : ""}
          </div>`, "لا توجد أوامر إنتاج")}`;

      $("#f")?.addEventListener("submit", async e => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.target));
        d.quantity = +d.quantity;
        d.created_by = profile.id;

        try {
          await insert("production_orders", d);
          render(p);
        } catch (x) {
          alert(x.message);
        }
      });

      v.querySelectorAll("[data-status]").forEach(s => {
        s.onchange = async () => {
          const { error } = await sb
            .from("production_orders")
            .update({ status: s.value })
            .eq("id", s.dataset.status);

          if (error) alert(error.message);
          else render(p);
        };
      });
    }

    if (p === "finance") {
      const a = await rows("finance_entries");
      const expenses = a.filter(x => x.entry_type === "expense")
        .reduce((s, x) => s + Number(x.amount), 0);
      const income = a.filter(x => x.entry_type === "income")
        .reduce((s, x) => s + Number(x.amount), 0);

      v.innerHTML = `
        <div class="grid">
          ${metric("إيداعات", money(income))}
          ${metric("مصروفات", money(expenses))}
          ${metric("صافي الحركات", money(income - expenses))}
          ${metric("عدد الحركات", a.length)}
        </div>
        ${canWrite() ? `
          <div class="card" style="margin-top:14px">
            <h3>تسجيل حركة مالية</h3>
            <form id="f" class="formgrid">
              <div><label>نوع الحركة</label>
                <select name="entry_type">
                  <option value="expense">مصروف</option>
                  <option value="income">إيداع / دخل</option>
                </select>
              </div>
              <div><label>المبلغ</label><input name="amount" type="number" min=".01" step=".01" required></div>
              <div class="full"><label>البيان</label><input name="description" required></div>
              <div class="full"><button class="btn">تسجيل الحركة</button></div>
            </form>
          </div>` : ""}
        <h3 class="section">سجل الخزنة</h3>
        ${list(a, x => `
          <div class="item row">
            <div>
              <strong>${esc(x.description)}</strong>
              <small>${x.entry_type === "expense" ? "مصروف" : "دخل"} • ${new Date(x.created_at).toLocaleDateString("ar-EG")}</small>
            </div>
            <b>${money(x.amount)}</b>
          </div>`, "لا توجد حركات مالية")}`;

      $("#f")?.addEventListener("submit", async e => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.target));
        d.amount = +d.amount;
        d.created_by = profile.id;

        try {
          await insert("finance_entries", d);
          render(p);
        } catch (x) {
          alert(x.message);
        }
      });
    }

    if (p === "sales") {
      const a = await rows("sales");

      v.innerHTML = `
        ${canWrite() ? `
          <div class="card">
            <h3>تسجيل عملية بيع</h3>
            <form id="f" class="formgrid">
              <div><label>المنتج</label>
                <select name="product">
                  <option>Hoodie</option><option>Bomber</option><option>Zip-up</option><option>Varsity</option><option>Puffer</option>
                </select>
              </div>
              <div><label>الكمية</label><input name="quantity" type="number" min="1" required></div>
              <div><label>سعر الوحدة</label><input name="unit_price" type="number" min=".01" step=".01" required></div>
              <div><label>اسم العميل</label><input name="customer_name"></div>
              <div class="full"><button class="btn">حفظ البيع</button></div>
            </form>
          </div>` : ""}
        <h3 class="section">المبيعات</h3>
        ${list(a, x => `
          <div class="item row">
            <div>
              <strong>${esc(x.product)} × ${x.quantity}</strong>
              <small>${esc(x.customer_name || "عميل نقدي")}</small>
            </div>
            <b class="gold">${money(x.total)}</b>
          </div>`, "لا توجد مبيعات")}`;

      $("#f")?.addEventListener("submit", async e => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.target));
        d.quantity = +d.quantity;
        d.unit_price = +d.unit_price;
        d.total = d.quantity * d.unit_price;
        d.created_by = profile.id;

        try {
          await insert("sales", d);
          render(p);
        } catch (x) {
          alert(x.message);
        }
      });
    }

    if (p === "staff") {
      if (!isCEO()) {
        v.innerHTML = '<div class="empty">عرض بيانات الفريق متاح للمدير التنفيذي فقط.</div>';
        return;
      }

      const a = await rows("profiles", "created_at");

      v.innerHTML = `
        <h3 class="section">حسابات الفريق</h3>
        ${list(a, x => `
          <div class="item row">
            <div>
              <strong>${esc(x.full_name || "بدون اسم")}</strong>
              <small>${esc(x.email || "")} • ${roleName(x.role)}</small>
            </div>
            <span class="status">${x.active ? "نشط" : "موقوف"}</span>
          </div>`, "لا يوجد مستخدمون")}`;
    }

    if (p === "reports") {
      const [inv, prod, sales, moves] = await Promise.all([
        rows("inventory"),
        rows("production_orders"),
        rows("sales"),
        rows("finance_entries")
      ]);

      const low = inv.filter(x => +x.quantity <= +x.reorder_level);

      v.innerHTML = `
        <div class="grid">
          ${metric("أصناف وصلت حد الطلب", low.length)}
          ${metric("إنتاج مكتمل", prod.filter(x => x.status === "completed").length)}
          ${metric("إنتاج قيد التنفيذ", prod.filter(x => !["completed","cancelled"].includes(x.status)).length)}
          ${metric("قيمة المبيعات", money(sales.reduce((s, x) => s + Number(x.total), 0)))}
        </div>
        <h3 class="section">تنبيهات المخزون</h3>
        ${list(low, x => `
          <div class="item">
            <strong>${esc(x.name)}</strong>
            <small>المتاح ${x.quantity} ${esc(x.unit || "")}</small>
          </div>`, "لا توجد تنبيهات مخزون حاليًا")}`;
    }

    if (p === "settings") {
      v.innerHTML = `
        <div class="card">
          <h3>بيانات المصنع</h3>
          <p class="muted">رأس المال الابتدائي المعتمد: 70,000 جنيه. يمكن تعديل بيانات المشروع من قاعدة البيانات لاحقًا.</p>
          <p class="muted">الدور الحالي: <b class="gold">${roleName(profile.role)}</b></p>
          <p class="muted">المستخدم: ${esc(profile.email || "")}</p>
          <button class="btn secondary" id="reload">تحديث البيانات</button>
        </div>`;

      $("#reload").onclick = () => render(p);
    }

  } catch (err) {
    v.innerHTML = `
      <div class="empty">
        حدث خطأ أثناء تحميل البيانات: ${esc(err.message || err)}
        <br>راجع إعداد قاعدة البيانات والصلاحيات.
      </div>`;
  }
}

if (sb) {
  sb.auth.getSession().then(async ({ data }) => {
    if (data.session) await loadProfile(data.session.user);
  });

  sb.auth.onAuthStateChange(async (_event, session) => {
    if (session && !profile) await loadProfile(session.user);
  });
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () =>
    navigator.serviceWorker.register("./sw.js").catch(() => {})
  );
}
