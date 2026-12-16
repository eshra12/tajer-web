import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const ready = !SUPABASE_URL.includes("YOUR_") && !SUPABASE_ANON_KEY.includes("YOUR_");
const db = ready ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

const $ = id => document.getElementById(id);
const msg = (id, t) => { if ($(id)) $(id).textContent = t || ""; };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));

async function need() {
  if (!db) {
    alert("أضف رابط Supabase ومفتاح anon في config.js ثم أعد رفع الملفات.");
    return false;
  }
  return true;
}

async function current() {
  if (!await need()) return null;
  const { data, error } = await db.auth.getSession();
  if (error || !data.session) return null;
  return data.session;
}

function slugify(s) {
  return s.toLowerCase().trim().replace(/[^a-z0-9؀-ۿ]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "my-store";
}

async function getStore(uid) {
  const { data, error } = await db.from("stores").select("*").eq("owner_id", uid).maybeSingle();
  if (error) throw error;
  return data;
}

async function bootAuth() {
  if ($("loginForm")) {
    $("loginForm").onsubmit = async e => {
      e.preventDefault();
      if (!await need()) return;
      const { error } = await db.auth.signInWithPassword({
        email: $("email").value,
        password: $("password").value
      });
      if (error) msg("msg", error.message);
      else location.href = "dashboard.html";
    };
  }

  if ($("signupForm")) {
    $("signupForm").onsubmit = async e => {
      e.preventDefault();
      if (!await need()) return;
      const { data, error } = await db.auth.signUp({
        email: $("email").value,
        password: $("password").value,
        options: {
          data: {
            full_name: $("name").value,
            store_name: $("storeName").value,
            phone: $("phone").value
          }
        }
      });
      if (error) {
        msg("msg", error.message);
        return;
      }
      msg("msg", data.session ? "تم إنشاء الحساب." : "تم إنشاء الحساب؛ راجع بريدك لتأكيده ثم سجّل الدخول.");
    };
  }

  if ($("forgot")) {
    $("forgot").onclick = async () => {
      if (!await need()) return;
      const email = $("email").value;
      if (!email) {
        msg("msg", "اكتب بريدك الإلكتروني أولاً.");
        return;
      }
      const { error } = await db.auth.resetPasswordForEmail(email, {
        redirectTo: new URL("reset-password.html", location.href).href
      });
      msg("msg", error ? error.message : "لو البريد مسجل، ستصلك رسالة إعادة تعيين كلمة المرور.");
    };
  }
}

async function bootDashboard() {
  const s = await current();
  if (!s) {
    location.href = "login.html";
    return;
  }

  const uid = s.user.id;
  let st;

  try {
    st = await getStore(uid);
  } catch (e) {
    alert(e.message);
    return;
  }

  const { data: sub } = await db.from("subscriptions").select("*").eq("user_id", uid).maybeSingle();

  $("welcome").textContent = "أهلاً " + (s.user.user_metadata.full_name || "بك");
  $("sname").value = st?.name || s.user.user_metadata.store_name || "";
  $("sdesc").value = st?.description || "";
  $("sphone").value = st?.whatsapp || s.user.user_metadata.phone || "";
  $("sslug").value = st?.slug || slugify($("sname").value);
  $("scolor").value = st?.theme_color || "#176b61";
  $("ssecondary").value = st?.secondary_color || "#d9a441";
  $("sfont").value = st?.font_family || "Cairo";
  $("scards").value = st?.card_style || "rounded";
  $("sbanner").value = st?.banner_text || "";

  if (st) {
    $("storeLink").hidden = false;
    $("storeLink").href = "store.html?slug=" + encodeURIComponent(st.slug);
  }

  $("subStatus").textContent = sub
    ? `الباقة ${sub.plan} • ${sub.status === "active" ? "مفعّلة" : "موقوفة"}`
    : "لا يوجد اشتراك";

  $("subscriptionInfo").textContent = sub
    ? `الباقة: ${sub.plan} — الحالة: ${sub.status} — تنتهي: ${sub.expires_at ? new Date(sub.expires_at).toLocaleDateString("ar-EG") : "غير محدد"}`
    : "لا يوجد اشتراك مسجل";

  await refreshStats(uid, st);
  if (st) await loadProducts(st.id);
  if (st) await loadOrders(st.id);

  $("saveStore").onclick = async () => {
    const name = $("sname").value.trim();
    if (!name) {
      msg("storeMsg", "اكتب اسم المتجر.");
      return;
    }

    const payload = {
      owner_id: uid,
      name,
      slug: slugify($("sslug").value || name),
      description: $("sdesc").value,
      whatsapp: $("sphone").value
    };

    const q = st
      ? db.from("stores").update(payload).eq("id", st.id)
      : db.from("stores").insert(payload);

    const { error } = await q;

    if (error) msg("storeMsg", error.message);
    else {
      msg("storeMsg", "تم حفظ بيانات المتجر.");
      location.reload();
    }
  };

  $("saveDesign").onclick = async () => {
    if (!st) {
      msg("designMsg", "احفظ بيانات المتجر أولاً.");
      return;
    }

    const { error } = await db.from("stores").update({
      theme_color: $("scolor").value,
      secondary_color: $("ssecondary").value,
      font_family: $("sfont").value,
      card_style: $("scards").value,
      banner_text: $("sbanner").value
    }).eq("id", st.id);

    msg("designMsg", error ? error.message : "تم حفظ التصميم.");
    if (!error) applyPreview();
  };

  $("scolor").oninput = applyPreview;
  $("preview").style.background = $("scolor").value;

  $("addProduct").onclick = async () => {
    if (!st) {
      msg("productMsg", "احفظ المتجر أولاً.");
      return;
    }

    const name = $("pname").value.trim();
    const price = Number($("price").value);

    if (!name || !Number.isFinite(price) || price < 0) {
      msg("productMsg", "تأكد من اسم المنتج والسعر.");
      return;
    }

    const { error } = await db.from("products").insert({
      store_id: st.id,
      name,
      price,
      stock: Number($("pstock").value) || 0,
      category: $("pcategory").value,
      image_url: $("pimage").value,
      description: $("pdesc").value
    });

    msg("productMsg", error ? error.message : "تمت إضافة المنتج.");

    if (!error) {
      ["pname", "price", "pstock", "pcategory", "pimage", "pdesc"].forEach(id => $(id).value = "");
      await loadProducts(st.id);
      await refreshStats(uid, st);
    }
  };

  $("refreshOrders").onclick = () => loadOrders(st?.id);
  $("exportProducts").onclick = () => exportProducts(st?.id);

  document.querySelectorAll(".tab").forEach(b => b.onclick = () => {
    document.querySelectorAll(".tab").forEach(x => x.classList.toggle("active", x === b));
    document.querySelectorAll(".tab-panel").forEach(x => x.hidden = x.id !== b.dataset.tab);
  });
}

function applyPreview() {
  if ($("preview")) $("preview").style.background = $("scolor").value;
}

async function refreshStats(uid, st) {
  const [p, o] = await Promise.all([
    st ? db.from("products").select("id", { count: "exact", head: true }).eq("store_id", st.id) : Promise.resolve({ count: 0 }),
    st ? db.from("orders").select("id,total", { count: "exact" }).eq("store_id", st.id) : Promise.resolve({ count: 0, data: [] })
  ]);

  $("stats").innerHTML = `
    <div class="stat"><b>${p.count || 0}</b><span>المنتجات</span></div>
    <div class="stat"><b>${o.count || 0}</b><span>الطلبات</span></div>
    <div class="stat"><b>${(o.data || []).reduce((a, x) => a + Number(x.total || 0), 0).toFixed(2)}</b><span>قيمة الطلبات المسجلة ج.م</span></div>
    <div class="stat"><b>${st ? "متاح" : "غير منشور"}</b><span>حالة المتجر</span></div>`;
}

async function loadProducts(storeId) {
  const { data, error } = await db.from("products").select("*")
    .eq("store_id", storeId).order("created_at", { ascending: false });

  if (error) {
    $("products").textContent = error.message;
    return;
  }

  $("products").innerHTML = (data || []).map(p => `
    <div class="product-row">
      <span><b>${esc(p.name)}</b><small> — ${Number(p.price).toFixed(2)} ج.م • مخزون ${p.stock ?? 0}</small></span>
      <button class="danger" data-del="${p.id}">حذف</button>
    </div>`).join("") || "لا توجد منتجات بعد.";

  $("products").querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
    if (!confirm("حذف المنتج؟")) return;
    const { error } = await db.from("products").delete().eq("id", b.dataset.del);
    if (error) alert(error.message);
    else loadProducts(storeId);
  });
}

async function loadOrders(storeId) {
  if (!storeId) return;

  const { data, error } = await db.from("orders").select("*")
    .eq("store_id", storeId).order("created_at", { ascending: false }).limit(100);

  if (error) {
    $("orders").innerHTML = `<tr><td colspan="6">${esc(error.message)}</td></tr>`;
    return;
  }

  $("orders").innerHTML = (data || []).map(o => `
    <tr>
      <td>${esc(o.customer_name)}</td>
      <td>${esc(o.customer_phone)}</td>
      <td>${Number(o.total).toFixed(2)} ج.م</td>
      <td>${esc(o.status)}</td>
      <td>${new Date(o.created_at).toLocaleDateString("ar-EG")}</td>
      <td>
        <select data-order="${o.id}">
          <option value="new" ${o.status === "new" ? "selected" : ""}>جديد</option>
          <option value="processing" ${o.status === "processing" ? "selected" : ""}>قيد التجهيز</option>
          <option value="shipped" ${o.status === "shipped" ? "selected" : ""}>تم الشحن</option>
          <option value="completed" ${o.status === "completed" ? "selected" : ""}>مكتمل</option>
          <option value="cancelled" ${o.status === "cancelled" ? "selected" : ""}>ملغي</option>
        </select>
      </td>
    </tr>`).join("") || '<tr><td colspan="6">لا توجد طلبات بعد.</td></tr>';

  $("orders").querySelectorAll("[data-order]").forEach(sel => sel.onchange = async () => {
    const { error } = await db.from("orders").update({ status: sel.value }).eq("id", sel.dataset.order);
    if (error) alert(error.message);
  });
}

async function exportProducts(storeId) {
  if (!storeId) return;

  const { data, error } = await db.from("products")
    .select("name,description,price,stock,category,image_url").eq("store_id", storeId);

  if (error) {
    alert(error.message);
    return;
  }

  const csv = [
    "name,description,price,stock,category,image_url",
    ...(data || []).map(p =>
      [p.name, p.description, p.price, p.stock, p.category, p.image_url]
        .map(v => '"' + String(v ?? "").replaceAll('"', '""') + '"').join(",")
    )
  ].join("\n");

  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = "tajer-products.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}

async function bootAdmin() {
  const s = await current();
  if (!s) {
    location.href = "login.html";
    return;
  }

  const { data: profile, error: pe } = await db.from("profiles")
    .select("role").eq("id", s.user.id).single();

  if (pe || profile?.role !== "admin") {
    $("users").innerHTML = '<tr><td colspan="7">غير مصرح.\nهذه الصفحة لمالك المنصة فقط.</td></tr>';
    return;
  }

  let rows = [];

  async function load() {
    const { data, error } = await db.from("admin_users_view").select("*")
      .order("created_at", { ascending: false });

    if (error) {
      $("users").innerHTML = `<tr><td colspan="7">${esc(error.message)}</td></tr>`;
      return;
    }

    rows = data || [];
    render();
  }

  function render() {
    const q = $("searchUsers").value.trim().toLowerCase();
    const filtered = rows.filter(u =>
      [u.full_name, u.email, u.store_name].some(v => String(v || "").toLowerCase().includes(q))
    );

    $("stats").innerHTML = `
      <div class="stat"><b>${rows.length}</b><span>إجمالي الحسابات</span></div>
      <div class="stat"><b>${rows.filter(x => x.subscription_status === "active").length}</b><span>اشتراكات مفعّلة</span></div>
      <div class="stat"><b>${rows.filter(x => x.subscription_status !== "active").length}</b><span>غير مفعّلين</span></div>
      <div class="stat"><b>${rows.filter(x => x.role === "admin").length}</b><span>مديرو المنصة</span></div>`;

    $("users").innerHTML = filtered.map(u => `
      <tr>
        <td>${esc(u.full_name || "-")}</td>
        <td>${esc(u.store_name || "-")}</td>
        <td>${esc(u.email || "-")}</td>
        <td>${esc(u.plan || "free")}</td>
        <td>${esc(u.subscription_status || "inactive")}</td>
        <td>${u.expires_at ? new Date(u.expires_at).toLocaleDateString("ar-EG") : "-"}</td>
        <td><button class="btn small" data-user="${u.user_id}" data-plan="${u.plan || "free"}" data-status="${u.subscription_status || "inactive"}">اختيار</button></td>
      </tr>`).join("") || '<tr><td colspan="7">لا توجد نتائج.</td></tr>';

    $("users").querySelectorAll("[data-user]").forEach(b => b.onclick = () => {
      $("targetUser").value = b.dataset.user;
      $("plan").value = b.dataset.plan;
      $("status").value = b.dataset.status;
    });
  }

  $("searchUsers").oninput = render;

  $("activate").onclick = async () => {
    const id = $("targetUser").value;
    if (!id) {
      msg("adminMsg", "اختر تاجراً أولاً.");
      return;
    }

    const { error } = await db.rpc("admin_set_subscription", {
      target_user_id: id,
      target_plan: $("plan").value,
      target_status: $("status").value,
      duration_days: Number($("days").value)
    });

    msg("adminMsg", error ? error.message : "تم تحديث الاشتراك.");
    if (!error) load();
  };

  await load();
}

async function bootStore() {
  if (!await need()) return;

  const slug = new URLSearchParams(location.search).get("slug");
  if (!slug) {
    msg("storeError", "رابط المتجر غير مكتمل.");
    return;
  }

  const { data: st, error } = await db.from("public_stores").select("*")
    .eq("slug", slug).maybeSingle();

  if (error || !st) {
    msg("storeError", "المتجر غير موجود أو اشتراكه غير نشط.");
    return;
  }

  document.title = st.name + " | تاجر ويب";
  $("storeName").textContent = st.name;
  $("storeDesc").textContent = st.description || "";
  $("bannerText").textContent = st.banner_text || "اكتشف منتجاتنا";

  document.documentElement.style.setProperty("--accent", st.theme_color || "#176b61");
  document.documentElement.style.setProperty("--gold", st.secondary_color || "#d9a441");
  document.body.style.fontFamily = `"${st.font_family || "Cairo"}",sans-serif`;

  if (st.card_style === "square") {
    document.querySelectorAll(".item").forEach(x => x.style.borderRadius = "3px");
  }

  const phone = (st.whatsapp || "").replace(/\D/g, "");
  $("whatsapp").href = phone ? "https://wa.me/" + phone : "javascript:void(0)";

  const { data: ps, error: pe } = await db.from("public_products").select("*")
    .eq("store_id", st.id).order("created_at", { ascending: false });

  if (pe) {
    msg("storeError", pe.message);
    return;
  }

  $("productCount").textContent = (ps || []).length + " منتج";

  $("publicProducts").innerHTML = (ps || []).map(p => `
    <article class="item">
      ${p.image_url ? `<img loading="lazy" src="${esc(p.image_url)}" alt="${esc(p.name)}">` : ""}
      <h3>${esc(p.name)}</h3>
      <p>${esc(p.description || "")}</p>
      <strong>${Number(p.price).toFixed(2)} ج.م</strong>
      <button class="btn full" data-order-product="${p.id}" data-order-name="${esc(p.name)}">اطلب الآن</button>
    </article>`).join("") || "لا توجد منتجات متاحة حالياً.";

  if (st.card_style === "square") {
    document.querySelectorAll("#publicProducts .item").forEach(x => x.style.borderRadius = "4px");
  }

  let chosenProduct = null;

  $("publicProducts").querySelectorAll("[data-order-product]").forEach(b => b.onclick = () => {
    chosenProduct = b.dataset.orderProduct;
    $("orderProduct").textContent = "المنتج: " + b.dataset.orderName;
    $("orderQty").value = 1;
    $("orderMsg").textContent = "";
    $("orderDialog").showModal();
  });

  $("closeOrder").onclick = () => $("orderDialog").close();

  $("orderForm").onsubmit = async e => {
    e.preventDefault();

    const { data, error } = await db.rpc("place_store_order", {
      target_slug: slug,
      customer: $("customerName").value,
      phone: $("customerPhone").value,
      address: $("customerAddress").value,
      cart: [{ product_id: chosenProduct, quantity: Number($("orderQty").value) }]
    });

    if (error) {
      msg("orderMsg", error.message);
      return;
    }

    msg("orderMsg", "تم تسجيل طلبك بنجاح.\nرقم الطلب: " + data);
    $("orderForm").reset();
    setTimeout(() => $("orderDialog").close(), 1800);
  };
}

if ($("logout")) {
  $("logout").onclick = async () => {
    if (db) await db.auth.signOut();
    location.href = "index.html";
  };
}

bootAuth();

if (location.pathname.endsWith("/dashboard.html")) bootDashboard();
if (location.pathname.endsWith("/admin.html")) bootAdmin();
if (location.pathname.endsWith("/store.html")) bootStore();
