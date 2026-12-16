import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const ready =
  SUPABASE_URL &&
  SUPABASE_ANON_KEY &&
  !SUPABASE_URL.includes("YOUR_") &&
  !SUPABASE_ANON_KEY.includes("YOUR_");

const db = ready ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

const $ = id => document.getElementById(id);

const msg = (id, text) => {
  const el = $(id);
  if (el) el.textContent = text || "";
};

const esc = value =>
  String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);

async function need() {
  if (!db) {
    alert("إعدادات Supabase غير مكتملة. راجع ملف config.js");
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

function slugify(value) {
  return value.toLowerCase().trim()
    .replace(/[^a-z0-9؀-ۿ]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50) || "my-store";
}

async function getStore(uid) {
  const { data, error } = await db
    .from("stores")
    .select("*")
    .eq("owner_id", uid)
    .maybeSingle();

  if (error) throw error;

  return data;
}

/* تسجيل الدخول وإنشاء الحساب */

async function bootAuth() {

  const loginForm = $("loginForm");

  if (loginForm) {
    loginForm.addEventListener("submit", async event => {
      event.preventDefault();

      if (!await need()) return;

      const button = loginForm.querySelector('button[type="submit"], button:not([type])');
      if (button) {
        button.disabled = true;
        button.textContent = "جارٍ تسجيل الدخول...";
      }

      msg("msg", "");

      try {
        const { data, error } = await db.auth.signInWithPassword({
          email: $("email").value.trim(),
          password: $("password").value
        });

        if (error) throw error;

        if (!data.session) {
          throw new Error("لم يتم إنشاء جلسة دخول. حاول مرة أخرى.");
        }

        msg("msg", "تم تسجيل الدخول بنجاح. جارٍ فتح لوحة التحكم...");

        location.href = "dashboard.html";

      } catch (error) {
        msg("msg", "تعذر تسجيل الدخول: " + error.message);

        if (button) {
          button.disabled = false;
          button.textContent = "دخول إلى حسابي";
        }
      }
    });
  }

  const signupForm = $("signupForm");

  if (signupForm) {
    signupForm.addEventListener("submit", async event => {
      event.preventDefault();

      if (!await need()) return;

      const { data, error } = await db.auth.signUp({
        email: $("email").value.trim(),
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

      msg(
        "msg",
        data.session
          ? "تم إنشاء الحساب بنجاح."
          : "تم إنشاء الحساب. راجع بريدك الإلكتروني لتأكيد الحساب."
      );
    });
  }

  const forgot = $("forgot");

  if (forgot) {
    forgot.addEventListener("click", async () => {
      if (!await need()) return;

      const email = $("email").value.trim();

      if (!email) {
        msg("msg", "اكتب بريدك الإلكتروني أولاً.");
        return;
      }

      const { error } = await db.auth.resetPasswordForEmail(email, {
        redirectTo: new URL("reset-password.html", location.href).href
      });

      msg(
        "msg",
        error
          ? error.message
          : "إذا كان البريد مسجلاً، ستصلك رسالة إعادة تعيين كلمة المرور."
      );
    });
  }
}

/* لوحة تحكم التاجر */

async function bootDashboard() {

  const session = await current();

  if (!session) {
    location.href = "login.html";
    return;
  }

  const uid = session.user.id;

  let store;

  try {
    store = await getStore(uid);
  } catch (error) {
    alert(error.message);
    return;
  }

  const { data: subscription } = await db
    .from("subscriptions")
    .select("*")
    .eq("user_id", uid)
    .maybeSingle();

  $("welcome").textContent =
    "أهلاً " + (session.user.user_metadata.full_name || "بك");

  $("sname").value =
    store?.name || session.user.user_metadata.store_name || "";

  $("sdesc").value = store?.description || "";

  $("sphone").value =
    store?.whatsapp || session.user.user_metadata.phone || "";

  $("sslug").value =
    store?.slug || slugify($("sname").value);

  $("scolor").value = store?.theme_color || "#176b61";
  $("ssecondary").value = store?.secondary_color || "#d9a441";
  $("sfont").value = store?.font_family || "Cairo";
  $("scards").value = store?.card_style || "rounded";
  $("sbanner").value = store?.banner_text || "";

  if (store) {
    $("storeLink").hidden = false;
    $("storeLink").href =
      "store.html?slug=" + encodeURIComponent(store.slug);
  }

  $("subStatus").textContent = subscription
    ? `الباقة ${subscription.plan} • ${subscription.status === "active" ? "مفعّلة" : "موقوفة"}`
    : "لا يوجد اشتراك";

  $("subscriptionInfo").textContent = subscription
    ? `الباقة: ${subscription.plan} — الحالة: ${subscription.status} — تنتهي: ${
        subscription.expires_at
          ? new Date(subscription.expires_at).toLocaleDateString("ar-EG")
          : "غير محدد"
      }`
    : "لا يوجد اشتراك مسجل";

  await refreshStats(uid, store);

  if (store) {
    await loadProducts(store.id);
    await loadOrders(store.id);
  }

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

    const query = store
      ? db.from("stores").update(payload).eq("id", store.id)
      : db.from("stores").insert(payload);

    const { error } = await query;

    if (error) {
      msg("storeMsg", error.message);
    } else {
      msg("storeMsg", "تم حفظ بيانات المتجر.");
      location.reload();
    }
  };

  $("saveDesign").onclick = async () => {

    if (!store) {
      msg("designMsg", "احفظ بيانات المتجر أولاً.");
      return;
    }

    const { error } = await db
      .from("stores")
      .update({
        theme_color: $("scolor").value,
        secondary_color: $("ssecondary").value,
        font_family: $("sfont").value,
        card_style: $("scards").value,
        banner_text: $("sbanner").value
      })
      .eq("id", store.id);

    msg(
      "designMsg",
      error ? error.message : "تم حفظ التصميم."
    );

    if (!error) applyPreview();
  };

  $("scolor").oninput = applyPreview;
  $("preview").style.background = $("scolor").value;

  $("addProduct").onclick = async () => {

    if (!store) {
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
      store_id: store.id,
      name,
      price,
      stock: Number($("pstock").value) || 0,
      category: $("pcategory").value,
      image_url: $("pimage").value,
      description: $("pdesc").value
    });

    msg(
      "productMsg",
      error ? error.message : "تمت إضافة المنتج."
    );

    if (!error) {
      ["pname", "price", "pstock", "pcategory", "pimage", "pdesc"]
        .forEach(id => $(id).value = "");

      await loadProducts(store.id);
      await refreshStats(uid, store);
    }
  };

  $("refreshOrders").onclick = () => loadOrders(store?.id);
  $("exportProducts").onclick = () => exportProducts(store?.id);

  document.querySelectorAll(".tab").forEach(button => {
    button.onclick = () => {
      document.querySelectorAll(".tab").forEach(item =>
        item.classList.toggle("active", item === button)
      );

      document.querySelectorAll(".tab-panel").forEach(panel => {
        panel.hidden = panel.id !== button.dataset.tab;
      });
    };
  });
}

function applyPreview() {
  if ($("preview")) {
    $("preview").style.background = $("scolor").value;
  }
}

async function refreshStats(uid, store) {

  const [products, orders] = await Promise.all([

    store
      ? db.from("products").select("id", { count: "exact", head: true })
          .eq("store_id", store.id)
      : Promise.resolve({ count: 0 }),

    store
      ? db.from("orders").select("id,total", { count: "exact" })
          .eq("store_id", store.id)
      : Promise.resolve({ count: 0, data: [] })
  ]);

  $("stats").innerHTML = `
    <div class="stat"><b>${products.count || 0}</b><span>المنتجات</span></div>
    <div class="stat"><b>${orders.count || 0}</b><span>الطلبات</span></div>
    <div class="stat"><b>${(orders.data || []).reduce((sum, item) => sum + Number(item.total || 0), 0).toFixed(2)}</b><span>قيمة الطلبات المسجلة ج.م</span></div>
    <div class="stat"><b>${store ? "متاح" : "غير منشور"}</b><span>حالة المتجر</span></div>
  `;
}

async function loadProducts(storeId) {

  const { data, error } = await db
    .from("products")
    .select("*")
    .eq("store_id", storeId)
    .order("created_at", { ascending: false });

  if (error) {
    $("products").textContent = error.message;
    return;
  }

  $("products").innerHTML = (data || []).map(product => `
    <div class="product-row">
      <span>
        <b>${esc(product.name)}</b>
        <small> — ${Number(product.price).toFixed(2)} ج.م • مخزون ${product.stock ?? 0}</small>
      </span>
      <button class="danger" data-del="${product.id}">حذف</button>
    </div>
  `).join("") || "لا توجد منتجات بعد.";

  $("products").querySelectorAll("[data-del]").forEach(button => {
    button.onclick = async () => {
      if (!confirm("حذف المنتج؟")) return;

      const { error } = await db
        .from("products")
        .delete()
        .eq("id", button.dataset.del);

      if (error) {
        alert(error.message);
      } else {
        loadProducts(storeId);
      }
    };
  });
}

async function loadOrders(storeId) {

  if (!storeId) return;

  const { data, error } = await db
    .from("orders")
    .select("*")
    .eq("store_id", storeId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    $("orders").innerHTML =
      `<tr><td colspan="6">${esc(error.message)}</td></tr>`;
    return;
  }

  $("orders").innerHTML = (data || []).map(order => `
    <tr>
      <td>${esc(order.customer_name)}</td>
      <td>${esc(order.customer_phone)}</td>
      <td>${Number(order.total).toFixed(2)} ج.م</td>
      <td>${esc(order.status)}</td>
      <td>${new Date(order.created_at).toLocaleDateString("ar-EG")}</td>
      <td>
        <select data-order="${order.id}">
          <option value="new" ${order.status === "new" ? "selected" : ""}>جديد</option>
          <option value="processing" ${order.status === "processing" ? "selected" : ""}>قيد التجهيز</option>
          <option value="shipped" ${order.status === "shipped" ? "selected" : ""}>تم الشحن</option>
          <option value="completed" ${order.status === "completed" ? "selected" : ""}>مكتمل</option>
          <option value="cancelled" ${order.status === "cancelled" ? "selected" : ""}>ملغي</option>
        </select>
      </td>
    </tr>
  `).join("") || '<tr><td colspan="6">لا توجد طلبات بعد.</td></tr>';

  $("orders").querySelectorAll("[data-order]").forEach(select => {
    select.onchange = async () => {
      const { error } = await db
        .from("orders")
        .update({ status: select.value })
        .eq("id", select.dataset.order);

      if (error) alert(error.message);
    };
  });
}

async function exportProducts(storeId) {

  if (!storeId) return;

  const { data, error } = await db
    .from("products")
    .select("name,description,price,stock,category,image_url")
    .eq("store_id", storeId);

  if (error) {
    alert(error.message);
    return;
  }

  const csv = [
    "name,description,price,stock,category,image_url",
    ...(data || []).map(product =>
      [
        product.name,
        product.description,
        product.price,
        product.stock,
        product.category,
        product.image_url
      ].map(value =>
        '"' + String(value ?? "").replaceAll('"', '""') + '"'
      ).join(",")
    )
  ].join("\n");

  const link = document.createElement("a");

  link.href = URL.createObjectURL(
    new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8"
    })
  );

  link.download = "tajer-products.csv";
  link.click();

  URL.revokeObjectURL(link.href);
}

/* لوحة تحكم الأدمن */

async function bootAdmin() {

  const session = await current();

  if (!session) {
    location.href = "login.html";
    return;
  }

  const { data: profile, error: profileError } = await db
    .from("profiles")
    .select("role")
    .eq("id", session.user.id)
    .single();

  if (profileError || profile?.role !== "admin") {
    $("users").innerHTML =
      '<tr><td colspan="7">غير مصرح. هذه الصفحة لمالك المنصة فقط.</td></tr>';
    return;
  }

  let rows = [];

  async function load() {

    const { data, error } = await db
      .from("admin_users_view")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      $("users").innerHTML =
        `<tr><td colspan="7">${esc(error.message)}</td></tr>`;
      return;
    }

    rows = data || [];
    render();
  }

  function render() {

    const query = $("searchUsers").value.trim().toLowerCase();

    const filtered = rows.filter(user =>
      [user.full_name, user.email, user.store_name]
        .some(value => String(value || "").toLowerCase().includes(query))
    );

    $("stats").innerHTML = `
      <div class="stat"><b>${rows.length}</b><span>إجمالي الحسابات</span></div>
      <div class="stat"><b>${rows.filter(user => user.subscription_status === "active").length}</b><span>اشتراكات مفعّلة</span></div>
      <div class="stat"><b>${rows.filter(user => user.subscription_status !== "active").length}</b><span>غير مفعّلين</span></div>
      <div class="stat"><b>${rows.filter(user => user.role === "admin").length}</b><span>مديرو المنصة</span></div>
    `;

    $("users").innerHTML = filtered.map(user => `
      <tr>
        <td>${esc(user.full_name || "-")}</td>
        <td>${esc(user.store_name || "-")}</td>
        <td>${esc(user.email || "-")}</td>
        <td>${esc(user.plan || "free")}</td>
        <td>${esc(user.subscription_status || "inactive")}</td>
        <td>${user.expires_at ? new Date(user.expires_at).toLocaleDateString("ar-EG") : "-"}</td>
        <td>
          <button class="btn small"
            data-user="${user.user_id}"
            data-plan="${user.plan || "free"}"
            data-status="${user.subscription_status || "inactive"}">
            اختيار
          </button>
        </td>
      </tr>
    `).join("") || '<tr><td colspan="7">لا توجد نتائج.</td></tr>';

    $("users").querySelectorAll("[data-user]").forEach(button => {
      button.onclick = () => {
        $("targetUser").value = button.dataset.user;
        $("plan").value = button.dataset.plan;
        $("status").value = button.dataset.status;
      };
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

    msg(
      "adminMsg",
      error ? error.message : "تم تحديث الاشتراك."
    );

    if (!error) load();
  };

  await load();
}

/* صفحة المتجر */

async function bootStore() {

  if (!await need()) return;

  const slug = new URLSearchParams(location.search).get("slug");

  if (!slug) {
    msg("storeError", "رابط المتجر غير مكتمل.");
    return;
  }

  const { data: store, error } = await db
    .from("public_stores")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();

  if (error || !store) {
    msg("storeError", "المتجر غير موجود أو اشتراكه غير نشط.");
    return;
  }

  document.title = store.name + " | تاجر ويب";

  $("storeName").textContent = store.name;
  $("storeDesc").textContent = store.description || "";
  $("bannerText").textContent = store.banner_text || "اكتشف منتجاتنا";

  document.documentElement.style.setProperty(
    "--accent",
    store.theme_color || "#176b61"
  );

  document.documentElement.style.setProperty(
    "--gold",
    store.secondary_color || "#d9a441"
  );

  document.body.style.fontFamily =
    `"${store.font_family || "Cairo"}",sans-serif`;

  const phone = (store.whatsapp || "").replace(/\D/g, "");

  $("whatsapp").href = phone
    ? "https://wa.me/" + phone
    : "javascript:void(0)";

  const { data: products, error: productsError } = await db
    .from("public_products")
    .select("*")
    .eq("store_id", store.id)
    .order("created_at", { ascending: false });

  if (productsError) {
    msg("storeError", productsError.message);
    return;
  }

  $("productCount").textContent =
    (products || []).length + " منتج";

  $("publicProducts").innerHTML = (products || []).map(product => `
    <article class="item">
      ${product.image_url
        ? `<img loading="lazy" src="${esc(product.image_url)}" alt="${esc(product.name)}">`
        : ""}
      <h3>${esc(product.name)}</h3>
      <p>${esc(product.description || "")}</p>
      <strong>${Number(product.price).toFixed(2)} ج.م</strong>
      <button class="btn full"
        data-order-product="${product.id}"
        data-order-name="${esc(product.name)}">
        اطلب الآن
      </button>
    </article>
  `).join("") || "لا توجد منتجات متاحة حالياً.";

  let chosenProduct = null;

  $("publicProducts").querySelectorAll("[data-order-product]").forEach(button => {
    button.onclick = () => {
      chosenProduct = button.dataset.orderProduct;

      $("orderProduct").textContent =
        "المنتج: " + button.dataset.orderName;

      $("orderQty").value = 1;
      $("orderMsg").textContent = "";

      $("orderDialog").showModal();
    };
  });

  $("closeOrder").onclick = () => $("orderDialog").close();

  $("orderForm").onsubmit = async event => {
    event.preventDefault();

    const { data, error } = await db.rpc("place_store_order", {
      target_slug: slug,
      customer: $("customerName").value,
      phone: $("customerPhone").value,
      address: $("customerAddress").value,
      cart: [{
        product_id: chosenProduct,
        quantity: Number($("orderQty").value)
      }]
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

/* تسجيل الخروج */

if ($("logout")) {
  $("logout").onclick = async () => {
    if (db) await db.auth.signOut();
    location.href = "index.html";
  };
}

/* تشغيل الصفحات */

bootAuth().catch(error => {
  console.error("Auth error:", error);
  msg("msg", "حدث خطأ أثناء تشغيل تسجيل الدخول: " + error.message);
});

if (location.pathname.endsWith("/dashboard.html")) {
  bootDashboard().catch(error => {
    console.error(error);
    alert("حدث خطأ في لوحة التحكم: " + error.message);
  });
}

if (location.pathname.endsWith("/admin.html")) {
  bootAdmin().catch(error => {
    console.error(error);
    alert("حدث خطأ في لوحة الأدمن: " + error.message);
  });
}

if (location.pathname.endsWith("/store.html")) {
  bootStore().catch(error => {
    console.error(error);
    msg("storeError", error.message);
  });
    }
