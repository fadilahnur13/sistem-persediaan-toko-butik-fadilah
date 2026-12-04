/* =====================================================
   SISTEM PERSEDIAAN TOKO BUTIK
   JavaScript + Supabase
===================================================== */


/* =====================================================
   VARIABEL GLOBAL
===================================================== */

let dataBarangJadi = [];
let dataBahanBaku = [];
let dataTransaksi = [];

let editBarangJadiId = null;
let editBahanBakuId = null;
let currentAccountingReport = null;
let lastLowStockNotificationSignature = null;
let catalogCodeSuggestionRequest = 0;
let dataSupplier = [];
let editSupplierId = null;
let dataFifoLayers = [];


/* =====================================================
   SAAT HALAMAN DIBUKA
===================================================== */

let activeUserId = null;
let applicationInitialized = false;

document.addEventListener("DOMContentLoaded", async function () {
    const loginForm = document.getElementById("loginForm");
    const logoutButton = document.getElementById("logoutButton");
    const togglePassword = document.getElementById("togglePassword");

    loginForm.addEventListener("submit", signIn);
    logoutButton.addEventListener("click", signOut);
    togglePassword.addEventListener("click", function () {
        const passwordInput = document.getElementById("loginPassword");
        const isVisible = passwordInput.type === "text";
        passwordInput.type = isVisible ? "password" : "text";
        togglePassword.setAttribute("aria-pressed", String(!isVisible));
        togglePassword.setAttribute(
            "aria-label",
            isVisible ? "Tampilkan kata sandi" : "Sembunyikan kata sandi"
        );
    });

    if (!supabaseClient) {
        setAuthMessage("Koneksi Supabase belum tersedia. Periksa konfigurasi dan koneksi internet.");
        document.getElementById("loginButton").disabled = true;
        return;
    }

    supabaseClient.auth.onAuthStateChange(function (_event, session) {
        setTimeout(function () {
            applyAuthSession(session).catch(function (error) {
                console.error("Gagal menyiapkan sesi:", error);
                showNotification("Gagal menyiapkan sesi akun. Muat ulang halaman dan coba lagi.", "error");
            });
        }, 0);
    });

    try {
        const { data: { session }, error } = await supabaseClient.auth.getSession();

        if (error) {
            console.error("Gagal memeriksa sesi:", error);
            setAuthMessage("Sesi tidak dapat diperiksa. Muat ulang halaman dan coba lagi.");
            return;
        }

        await applyAuthSession(session);
    } catch (error) {
        console.error("Gagal memeriksa sesi:", error);
        setAuthMessage("Tidak dapat terhubung ke layanan login. Periksa koneksi internet lalu coba lagi.");
    }
});

async function signIn(event) {
    event.preventDefault();

    const loginButton = document.getElementById("loginButton");
    const email = document.getElementById("loginEmail").value.trim();
    const password = document.getElementById("loginPassword").value;

    loginButton.disabled = true;
    setAuthMessage("");

    try {
        const { error } = await supabaseClient.auth.signInWithPassword({ email, password });

        if (error) {
            console.error("Gagal masuk:", error);
            if (error.code === "email_not_confirmed") {
                setAuthMessage("Akun belum dikonfirmasi. Konfirmasi akun di Supabase Authentication → Users.");
            } else if (error.code === "invalid_credentials") {
                setAuthMessage("Supabase menolak email atau kata sandi. Pastikan kata sandi yang dimasukkan adalah kata sandi akun Supabase.");
            } else {
                setAuthMessage("Login gagal: " + error.message);
            }
            return;
        }

        document.getElementById("loginPassword").value = "";
    } catch (error) {
        console.error("Gagal menghubungi layanan login:", error);
        setAuthMessage("Tidak dapat terhubung ke layanan login. Periksa koneksi internet lalu coba lagi.");
    } finally {
        loginButton.disabled = false;
    }
}

async function signOut() {
    const logoutButton = document.getElementById("logoutButton");
    logoutButton.disabled = true;

    try {
        const { error } = await supabaseClient.auth.signOut();

        if (error) {
            console.error("Gagal keluar:", error);
            showNotification("Gagal keluar dari akun. Silakan coba lagi.", "error");
        }
    } catch (error) {
        console.error("Gagal menghubungi layanan autentikasi:", error);
        showNotification("Tidak dapat keluar karena layanan autentikasi tidak terjangkau.", "error");
    } finally {
        logoutButton.disabled = false;
    }
}

async function applyAuthSession(session) {
    const authScreen = document.getElementById("authScreen");
    const appShell = document.getElementById("appShell");

    if (!session) {
        activeUserId = null;
        applicationInitialized = false;
        appShell.hidden = true;
        authScreen.hidden = false;
        return;
    }

    authScreen.hidden = true;
    appShell.hidden = false;
    document.getElementById("currentUserEmail").textContent = session.user.email || "";

    if (activeUserId === session.user.id && applicationInitialized) {
        return;
    }

    activeUserId = session.user.id;
    applicationInitialized = true;
    await initializeApplication();
}

function setAuthMessage(message) {
    document.getElementById("authMessage").textContent = message;
}

async function initializeApplication() {

    console.log("Sistem Persediaan Toko Butik dimulai...");

    // Tanggal transaksi otomatis hari ini
    const tanggal = document.getElementById("tanggalTransaksi");

    if (tanggal) {

        const today = new Date();

        const year = today.getFullYear();

        const month = String(
            today.getMonth() + 1
        ).padStart(2, "0");

        const day = String(
            today.getDate()
        ).padStart(2, "0");

        tanggal.value = `${year}-${month}-${day}`;
    }


    // Buat pilihan barang transaksi
    createTransactionItemSelect();


    const jenisTransaksiInput = document.getElementById("jenisTransaksi");

    if (jenisTransaksiInput) {
        jenisTransaksiInput.addEventListener("change", function () {
            document.getElementById("hargaPerolehanTransaksi").value = "";
            document.getElementById("hargaJualTransaksi").value = "";
            document.getElementById("metodePembayaranTransaksi").value = "";
            document.getElementById("supplierTransaksi").value = "";
            document.getElementById("transaksiAsalRetur").value = "";
            document.getElementById("namaPelangganRetur").value = "";
            document.getElementById("kontakPelangganRetur").value = "";
            document.getElementById("kondisiRetur").value = "";
            document.getElementById("jumlahTransaksi").value = "";
            populateSupplierOptions();
            syncTransactionForm();
        });
        syncTransactionForm();
    }

    document.getElementById("supplierForm").addEventListener("submit", saveSupplier);
    document.getElementById("bahanBakuForm").addEventListener("submit", saveBahanBaku);
    document.getElementById("stockOpnameForm").addEventListener("submit", saveStockOpname);
    document.getElementById("opnameBarang").addEventListener("change", updateStockOpnamePreview);
    document.getElementById("opnameFisik").addEventListener("input", updateStockOpnamePreview);
    document.getElementById("kartuPersediaanBarang").addEventListener("change", loadInventoryCard);

    ["hargaPerolehanTransaksi", "hargaJualTransaksi", "jumlahTransaksi"].forEach(function (id) {
        document.getElementById(id).addEventListener("input", function () {
            syncTransactionFields();
            updateTransactionPreview();
        });
    });

    document.getElementById("itemTransaksi").addEventListener("change", function () {
        syncTransactionQuantity();
        syncTransactionFields();
        syncTransactionItemDetails();
        updateTransactionPreview();
    });

    document.getElementById("metodePembayaranTransaksi").addEventListener("change", updateTransactionPreview);
    document.getElementById("supplierTransaksi").addEventListener("change", function () {
        syncTransactionFields();
        updateTransactionPreview();
    });
    document.getElementById("addInternalMaterialRow").addEventListener("click", addInternalMaterialUsageRow);
    document.getElementById("internalMaterialUsageRows").addEventListener("input", updateTransactionPreview);
    document.getElementById("internalMaterialUsageRows").addEventListener("change", updateTransactionPreview);
    ["internalLaborCost", "internalOverheadCost", "targetGrossMargin"].forEach((id) => {
        document.getElementById(id).addEventListener("input", updateTransactionPreview);
    });
    document.getElementById("transaksiAsalRetur").addEventListener("change", function () {
        syncCustomerReturnFields();
        syncTransactionFields();
        updateTransactionPreview();
    });
    document.getElementById("kondisiRetur").addEventListener("change", updateTransactionPreview);

    const reportForm = document.getElementById("laporanForm");
    reportForm.addEventListener("submit", function (event) {
        event.preventDefault();
        loadAccountingReport();
    });

    const today = getTodayDateString();
    const monthStart = `${today.slice(0, 7)}-01`;
    document.getElementById("laporanDari").value = monthStart;
    document.getElementById("laporanSampai").value = today;
    document.getElementById("opnameTanggal").value = today;


    // Event form barang jadi
    const barangForm =
        document.getElementById(
            "barangJadiForm"
        );

    if (barangForm) {

        barangForm.addEventListener(
            "submit",
            saveBarangJadi
        );

        ["kategoriBarang", "namaBarang"].forEach(function (id) {
            document.getElementById(id).addEventListener("change", function () {
                if (editBarangJadiId) {
                    return;
                }

                const prefix = getProductCodePrefix(
                    document.getElementById("kategoriBarang").value,
                    document.getElementById("namaBarang").value
                );
                suggestCatalogCode(prefix, "kodeBarang", "barang_jadi", "kode_barang");
            });
        });
    }

    document.getElementById("kodeBahan").addEventListener("focus", function () {
        if (!editBahanBakuId && !this.value) {
            suggestCatalogCode("BB", "kodeBahan", "bahan_baku", "kode_bahan");
        }
    });

    // Event form transaksi
    const transaksiForm =
        document.getElementById(
            "transaksiForm"
        );

    if (transaksiForm) {

        transaksiForm.addEventListener(
            "submit",
            saveTransaksi
        );
    }


    [
        transaksiForm,
        document.getElementById("supplierForm"),
        document.getElementById("stockOpnameForm")
    ].forEach(function (form) {
        if (!form) return;
        ["input", "change"].forEach(function (eventName) {
            form.addEventListener(eventName, function () {
                form.dataset.dirty = "true";
            });
        });
    });


    // Load seluruh data
    await loadAllData();

}


/* =====================================================
   LOAD SEMUA DATA
===================================================== */

async function loadAllData() {

    try {

        await loadBarangJadi();

        await loadBahanBaku();

        await loadTransaksi();

        await loadPersediaan();

        await loadDashboard();

        await loadSuppliers();

        await loadStockOpnames();

        createTransactionItemSelect();

    } catch (error) {

        console.error(
            "Gagal memuat data:",
            error
        );

        showNotification(
            "Gagal memuat data dari Supabase.",
            "error"
        );
    }

}


/* =====================================================
   NAVIGASI HALAMAN
===================================================== */

function showPage(pageId, navId = pageId) {

    // Semua halaman disembunyikan
    const pages =
        document.querySelectorAll(".page");

    pages.forEach(function (page) {

        page.classList.remove(
            "active-page"
        );

    });


    // Halaman yang dipilih ditampilkan
    const selectedPage =
        document.getElementById(pageId);

    if (selectedPage) {

        selectedPage.classList.add(
            "active-page"
        );
    }


    // Update tombol navbar
    const buttons =
        document.querySelectorAll(
            ".nav-button"
        );

    buttons.forEach(function (button) {

        button.classList.remove("active");

    });


    buttons.forEach(function (button) {
        button.classList.toggle("active", button.dataset.navId === navId);
    });

    const pageHeadings = {
        dashboard: [
            "Selamat Datang di Boutique",
            "Ringkasan aset stok, ketersediaan pakaian, peringatan, dan HPP bulan ini."
        ],
        "barang-jadi": [
            "Barang Jadi",
            "Kelola SKU, kategori, warna, ukuran, harga jual, dan batas stok minimum."
        ],
        "bahan-baku": [
            "Bahan Baku",
            "Kelola SKU bahan, kategori, satuan ukur, dan batas stok minimum."
        ],
        supplier: [
            "Data Supplier",
            "Kelola vendor dan sumber pembelian persediaan."
        ],
        "stock-opname": [
            "Stock Opname",
            "Cocokkan stok fisik di butik dengan catatan sistem."
        ],
        "kartu-persediaan": [
            "Kartu Persediaan (FIFO)",
            "Lihat mutasi stok dan rincian lapisan biaya tertua yang masih tersisa."
        ],
        transaksi: [
            "Transaksi Stok",
            "Catat pembelian, pemakaian, penjualan, retur, dan mutasi persediaan."
        ],
        persediaan: [
            "Laporan Persediaan",
            "Rekap nilai aset bahan baku dan barang jadi berdasarkan layer FIFO."
        ],
        laporan: [
            "Laporan HPP",
            "Rekap harga pokok penjualan berdasarkan rentang tanggal."
        ]
    };
    const heading = pageHeadings[pageId];
    if (heading) {
        document.getElementById("currentPageTitle").textContent = heading[0];
        document.getElementById("currentPageDescription").textContent = heading[1];
    }

    if (pageId === "laporan") {
        loadAccountingReport();
    } else if (pageId === "barang-jadi") {
        loadBarangJadi();
    } else if (pageId === "bahan-baku") {
        loadBahanBaku();
    } else if (pageId === "supplier") {
        loadSuppliers();
    } else if (pageId === "stock-opname") {
        loadStockOpnames();
    } else if (pageId === "kartu-persediaan") {
        populateInventoryCardOptions();
        if (document.getElementById("kartuPersediaanBarang").value) loadInventoryCard();
    } else if (pageId === "persediaan") {
        loadPersediaan();
        loadStockOpnames();
    }

}

function openStockActivity() {
    const form = document.getElementById("transaksiForm");
    const typeSelect = document.getElementById("jenisTransaksi");
    if (form.dataset.dirty !== "true") {
        form.reset();
        form.dataset.dirty = "false";
        typeSelect.value = "";
        document.getElementById("tanggalTransaksi").value = getTodayDateString();
    }
    syncTransactionForm();
    showPage("transaksi");
}

async function loadSuppliers() {
    const { data, error } = await supabaseClient
        .from("supplier")
        .select("*")
        .eq("aktif", true)
        .in("jenis_sumber", ["VENDOR", "MITRA_PENJAHIT"])
        .order("nama_supplier", { ascending: true });
    if (error) {
        console.error("Gagal mengambil supplier:", error);
        showNotification("Gagal memuat data supplier.", "error");
        return;
    }

    dataSupplier = data || [];
    renderSuppliers();
    populateSupplierOptions();
}

function renderSuppliers() {
    const body = document.getElementById("supplierTableBody");
    if (!body) return;
    if (!dataSupplier.length) {
        body.innerHTML = '<tr><td colspan="6" class="empty-data">Belum ada data supplier.</td></tr>';
        return;
    }

    body.innerHTML = dataSupplier.map((supplier, index) => `
        <tr>
            <td>${index + 1}</td>
            <td>${escapeHTML(supplier.nama_supplier)}</td>
            <td>${escapeHTML({
                VENDOR: "Vendor / Pemasok",
                MITRA_PENJAHIT: "Mitra Penjahit"
            }[supplier.jenis_sumber] || "Vendor / Pemasok")}</td>
            <td>${escapeHTML(supplier.nomor_kontak || "-")}</td>
            <td>${escapeHTML(supplier.alamat || "-")}</td>
            <td>
                <button class="btn btn-warning btn-small" type="button" onclick="editSupplier(${supplier.id_supplier})">Edit</button>
                <button class="btn btn-danger btn-small" type="button" onclick="deleteSupplier(${supplier.id_supplier})">Arsipkan</button>
            </td>
        </tr>
    `).join("");
}

function populateSupplierOptions() {
    const select = document.getElementById("supplierTransaksi");
    const selected = select.value;
    const type = document.getElementById("jenisTransaksi").value;
    select.innerHTML = '<option value="">-- Pilih Sumber --</option>';
    if (type === "masuk_barang") {
        select.add(new Option("Internal", "INTERNAL"));
    }
    dataSupplier.forEach((supplier) => {
        const kinds = {
            VENDOR: "Vendor",
            MITRA_PENJAHIT: "Mitra penjahit"
        };
        select.add(new Option(
            `${kinds[supplier.jenis_sumber] || "Vendor"} — ${supplier.nama_supplier}`,
            supplier.id_supplier
        ));
    });
    if (selected === "INTERNAL" && type === "masuk_barang") {
        select.value = selected;
    } else if (dataSupplier.some((supplier) => String(supplier.id_supplier) === selected)) {
        select.value = selected;
    }
    updateTransactionEmptyStates();
}

function openSupplierForm() {
    editSupplierId = null;
    const form = document.getElementById("supplierForm");
    form.reset();
    form.dataset.dirty = "false";
    document.getElementById("supplierFormTitle").textContent = "Tambah Supplier";
    document.getElementById("supplierFormCard").classList.remove("hidden");
}

function closeSupplierForm() {
    editSupplierId = null;
    document.getElementById("supplierForm").dataset.dirty = "false";
    document.getElementById("supplierFormCard").classList.add("hidden");
}

function editSupplier(id) {
    const supplier = dataSupplier.find((item) => Number(item.id_supplier) === Number(id));
    if (!supplier) return;
    editSupplierId = Number(id);
    document.getElementById("supplierNama").value = supplier.nama_supplier || "";
    document.getElementById("supplierJenis").value = supplier.jenis_sumber || "VENDOR";
    document.getElementById("supplierKontak").value = supplier.nomor_kontak || "";
    document.getElementById("supplierAlamat").value = supplier.alamat || "";
    document.getElementById("supplierFormTitle").textContent = "Edit Supplier";
    document.getElementById("supplierFormCard").classList.remove("hidden");
}

async function saveSupplier(event) {
    event.preventDefault();
    const payload = {
        nama_supplier: document.getElementById("supplierNama").value.trim(),
        jenis_sumber: document.getElementById("supplierJenis").value,
        nomor_kontak: document.getElementById("supplierKontak").value.trim() || null,
        alamat: document.getElementById("supplierAlamat").value.trim() || null
    };
    if (!payload.nama_supplier
        || !["VENDOR", "MITRA_PENJAHIT"].includes(payload.jenis_sumber)) {
        showNotification("Isi nama supplier dan pilih jenis sumber yang valid.", "warning");
        return;
    }

    const query = editSupplierId
        ? supabaseClient.from("supplier").update(payload).eq("id_supplier", editSupplierId)
        : supabaseClient.from("supplier").insert([payload]);
    const { error } = await query;
    if (error) {
        console.error("Gagal menyimpan supplier:", error);
        showNotification(error.message || "Gagal menyimpan data supplier.", "error");
        return;
    }
    closeSupplierForm();
    showNotification("Data supplier berhasil disimpan.", "success");
    await loadSuppliers();
}

async function deleteSupplier(id) {
    if (!confirm("Arsipkan supplier ini? Data supplier tetap tersimpan pada riwayat pembelian.")) return;
    const { error } = await supabaseClient
        .from("supplier")
        .update({ aktif: false })
        .eq("id_supplier", id);
    if (error) {
        console.error("Gagal mengarsipkan supplier:", error);
        showNotification(error.message || "Gagal mengarsipkan supplier.", "error");
        return;
    }
    showNotification("Supplier berhasil diarsipkan.", "success");
    await loadSuppliers();
}

async function loadStockOpnames() {
    const { data, error } = await supabaseClient
        .from("stock_opname")
        .select("tanggal, stok_sistem, stok_fisik, selisih, catatan, barang_jadi(nama_barang, kode_barang, warna, ukuran), bahan_baku(nama_bahan, kode_bahan, satuan)")
        .order("tanggal", { ascending: false })
        .order("id_opname", { ascending: false });
    if (error) {
        console.error("Gagal mengambil riwayat stock opname:", error);
        showNotification("Gagal memuat riwayat stock opname.", "error");
        return;
    }
    const body = document.getElementById("stockOpnameTableBody");
    const reportBody = document.getElementById("stockOpnameReportBody");
    const opnames = data || [];
    const rows = opnames.length
        ? opnames.map((item) => {
            const name = item.bahan_baku
                ? `${item.bahan_baku.kode_bahan} - ${item.bahan_baku.nama_bahan}`
                : item.barang_jadi
                    ? `${item.barang_jadi.kode_barang} - ${item.barang_jadi.nama_barang} / ${item.barang_jadi.warna || "-"} / ${item.barang_jadi.ukuran || "-"}`
                    : "-";
            const unit = item.bahan_baku?.satuan || "pcs";
            return `
                <tr>
                    <td>${escapeHTML(item.tanggal)}</td>
                    <td>${escapeHTML(name)}</td>
                    <td>${formatDashboardQuantity(item.stok_sistem)} ${escapeHTML(unit)}</td>
                    <td>${formatDashboardQuantity(item.stok_fisik)} ${escapeHTML(unit)}</td>
                    <td>${Number(item.selisih) > 0 ? "+" : ""}${formatDashboardQuantity(item.selisih)} ${escapeHTML(unit)}</td>
                    <td>${escapeHTML(item.catatan || "-")}</td>
                </tr>
            `;
        }).join("")
        : '<tr><td colspan="6" class="empty-data">Belum ada stock opname.</td></tr>';
    body.innerHTML = rows;
    if (reportBody) reportBody.innerHTML = rows;
}

function parseInventorySelection(value) {
    const [type, idText] = String(value || "").split("-");
    const id = Number(idText);
    const item = type === "bahan"
        ? dataBahanBaku.find((record) => Number(record.id_bahan) === id)
        : type === "barang"
            ? dataBarangJadi.find((record) => Number(record.id_barang) === id)
            : null;
    return { type, id, item };
}

function getInventoryItemLabel(item, type) {
    return type === "bahan"
        ? `${item.kode_bahan} - ${item.nama_bahan}`
        : `${item.kode_barang} - ${item.nama_barang} / ${item.warna || "-"} / ${item.ukuran || "-"}`;
}

function populateStockOpnameOptions() {
    const select = document.getElementById("opnameBarang");
    if (!select) return;
    const selected = select.value;
    select.innerHTML = '<option value="">-- Pilih Persediaan --</option>';
    dataBarangJadi.forEach((item) => {
        select.add(new Option(
            `${getInventoryItemLabel(item, "barang")} (stok ${formatDashboardQuantity(item.stok)} pcs)`,
            `barang-${item.id_barang}`
        ));
    });
    dataBahanBaku.forEach((item) => {
        select.add(new Option(
            `${getInventoryItemLabel(item, "bahan")} (stok ${formatDashboardQuantity(item.stok)} ${item.satuan})`,
            `bahan-${item.id_bahan}`
        ));
    });
    if (Array.from(select.options).some((option) => option.value === selected)) select.value = selected;
}

function updateStockOpnamePreview() {
    const selected = parseInventorySelection(document.getElementById("opnameBarang").value);
    const physical = Number(document.getElementById("opnameFisik").value);
    const item = selected.item;
    const preview = document.getElementById("opnamePreview");
    if (!item) {
        preview.textContent = "Pilih persediaan untuk melihat stok sistem.";
        return;
    }
    const unit = selected.type === "bahan" ? item.satuan : "pcs";
    const difference = Number.isFinite(physical) ? physical - Number(item.stok) : null;
    preview.textContent = difference === null
        ? `Stok sistem: ${formatDashboardQuantity(item.stok)} ${unit}. Masukkan jumlah fisik untuk melihat selisih.`
        : `Stok sistem: ${formatDashboardQuantity(item.stok)} ${unit}. Selisih: ${difference > 0 ? "+" : ""}${formatDashboardQuantity(difference)} ${unit}.`;
}

async function saveStockOpname(event) {
    event.preventDefault();
    const date = document.getElementById("opnameTanggal").value;
    const selected = parseInventorySelection(document.getElementById("opnameBarang").value);
    const physical = Number(document.getElementById("opnameFisik").value);
    const note = document.getElementById("opnameCatatan").value.trim() || null;
    const validPrecision = selected.type === "bahan"
        ? Math.round(physical * 100) === physical * 100
        : Number.isInteger(physical);
    if (!date || !selected.item || !Number.isFinite(physical) || !validPrecision || physical < 0) {
        showNotification("Isi tanggal dan jumlah fisik yang valid; barang jadi harus bilangan bulat.", "warning");
        return;
    }
    const { error } = await supabaseClient.rpc("catat_stock_opname", {
        p_tanggal: date,
        p_id_item: selected.id,
        p_stok_fisik: physical,
        p_catatan: note,
        p_jenis_item: selected.type === "bahan" ? "BAHAN_BAKU" : "BARANG_JADI"
    });
    if (error) {
        console.error("Gagal menyimpan stock opname:", error);
        showNotification(error.message || "Gagal menyimpan stock opname.", "error");
        return;
    }
    const form = document.getElementById("stockOpnameForm");
    form.reset();
    form.dataset.dirty = "false";
    document.getElementById("opnameTanggal").value = getTodayDateString();
    showNotification("Stock opname dan penyesuaian stok berhasil disimpan.", "success");
    await Promise.all([loadStockOpnames(), loadBarangJadi(), loadBahanBaku(), loadPersediaan(), loadDashboard(), loadTransaksi()]);
    populateStockOpnameOptions();
    updateStockOpnamePreview();
}

function populateInventoryCardOptions() {
    const select = document.getElementById("kartuPersediaanBarang");
    if (!select) return;
    const selected = select.value;
    select.innerHTML = '<option value="">-- Pilih Persediaan --</option>';
    dataBarangJadi.forEach((item) => {
        select.add(new Option(
            `${item.kode_barang} - ${item.nama_barang} / ${item.warna || "-"} / ${item.ukuran || "-"}`,
            `barang-${item.id_barang}`
        ));
    });
    dataBahanBaku.forEach((item) => {
        select.add(new Option(
            `${item.kode_bahan} - ${item.nama_bahan} (${item.satuan})`,
            `bahan-${item.id_bahan}`
        ));
    });
    if (Array.from(select.options).some((option) => option.value === selected)) select.value = selected;
}

async function loadInventoryCard() {
    const selected = parseInventorySelection(document.getElementById("kartuPersediaanBarang").value);
    const itemId = selected.id;
    const item = selected.item;
    const itemField = selected.type === "bahan" ? "id_bahan" : "id_barang";
    const body = document.getElementById("kartuPersediaanBody");
    if (!item || !itemId) {
        body.innerHTML = '<tr><td colspan="8" class="empty-data">Pilih persediaan untuk melihat kartu FIFO.</td></tr>';
        return;
    }

    let transactions;
    let layers;
    let usages;
    try {
        [transactions, layers, usages] = await Promise.all([
            fetchAllSupabaseRows(supabaseClient.from("transaksi")
            .select("id_transaksi, id_konversi, tanggal, jenis_transaksi, jumlah, kondisi_retur, nilai_persediaan, harga_perolehan_satuan, keterangan")
            .eq(itemField, itemId)
            .order("tanggal", { ascending: true })
            .order("id_transaksi", { ascending: true })),
        fetchAllSupabaseRows(supabaseClient.from("lapisan_persediaan_fifo")
            .select("id_lapisan, id_transaksi, tanggal, jumlah_awal, jumlah_sisa, harga_perolehan_satuan, metode_asal")
            .eq(itemField, itemId)
            .order("tanggal", { ascending: true })
            .order("id_lapisan", { ascending: true })),
        fetchAllSupabaseRows(supabaseClient.from("pemakaian_lapisan_fifo")
            .select("id_transaksi, id_lapisan, jumlah_keluar, harga_perolehan_satuan, nilai_pemakaian, metode_hpp")
            .eq(itemField, itemId)
            .order("id_pemakaian", { ascending: true }))
        ]);

        const directTransactionIds = new Set(transactions.map((transaction) => Number(transaction.id_transaksi)));
        const relatedTransactionIds = Array.from(new Set(usages
            .map((usage) => Number(usage.id_transaksi))
            .filter((transactionId) => !directTransactionIds.has(transactionId))));
        if (relatedTransactionIds.length) {
            const relatedTransactions = await fetchAllSupabaseRows(supabaseClient.from("transaksi")
                .select("id_transaksi, id_konversi, tanggal, jenis_transaksi, jumlah, kondisi_retur, nilai_persediaan, harga_perolehan_satuan, keterangan")
                .in("id_transaksi", relatedTransactionIds));
            transactions = transactions.concat(relatedTransactions);
        }
    } catch (error) {
        console.error("Gagal memuat kartu persediaan:", error);
        showNotification(error.message || "Gagal memuat kartu persediaan.", "error");
        return;
    }

    const incoming = new Set([
        "MASUK", "MASUK_BARANG", "MASUK_INTERNAL", "OPNAME_MASUK", "OPNAME_MASUK_BAHAN",
        "SALDO_AWAL", "PENILAIAN_AWAL"
    ]);
    const outgoing = new Set([
        "BAHAN_KELUAR", "KELUAR", "RETUR_SUPPLIER", "RUSAK",
        "OPNAME_KELUAR", "OPNAME_KELUAR_BAHAN"
    ]);
    const usageByTransaction = new Map();
    usages.forEach((usage) => {
        const list = usageByTransaction.get(Number(usage.id_transaksi)) || [];
        list.push(usage);
        usageByTransaction.set(Number(usage.id_transaksi), list);
    });
    const layersByTransaction = new Map();
    layers.forEach((layer) => {
        if (!layer.id_transaksi) return;
        const list = layersByTransaction.get(Number(layer.id_transaksi)) || [];
        list.push(layer);
        layersByTransaction.set(Number(layer.id_transaksi), list);
    });
    transactions.sort((left, right) =>
        String(left.tanggal).localeCompare(String(right.tanggal))
        || Number(left.id_transaksi) - Number(right.id_transaksi)
    );
    const events = transactions.map((transaction) => {
        const type = String(transaction.jenis_transaksi || "").toUpperCase();
        const transactionId = Number(transaction.id_transaksi);
        const transactionUsages = usageByTransaction.get(transactionId) || [];
        const customerReturn = type === "RETUR_PELANGGAN";
        const customerReturnSellable = customerReturn && transaction.kondisi_retur === "LAYAK_JUAL";
        const quantityIn = incoming.has(type) || customerReturnSellable
            ? Number(transaction.jumlah)
            : 0;
        const quantityOut = outgoing.has(type) ? Number(transaction.jumlah) : 0;
        const createdLayers = layersByTransaction.get(transactionId) || [];
        const unit = selected.type === "bahan" ? item.satuan : "pcs";
        const layerDetail = createdLayers.map((layer) =>
            `${layer.jumlah_awal} ${unit} × ${formatRupiah(layer.harga_perolehan_satuan)}`
        ).join("; ");
        const usageDetail = transactionUsages.map((usage) =>
            `${usage.jumlah_keluar} ${unit} × ${formatRupiah(usage.harga_perolehan_satuan)} (${usage.metode_hpp}, lapisan #${usage.id_lapisan})`
        ).join("; ");
        const labels = {
            MASUK: "Pembelian bahan baku",
            BAHAN_KELUAR: transaction.id_konversi
                ? "Bahan untuk barang jadi"
                : "Pemakaian bahan baku",
            MASUK_BARANG: "Stok masuk",
            MASUK_INTERNAL: "Barang jadi dari bahan FIFO",
            KELUAR: "Penjualan",
            RETUR_SUPPLIER: "Retur supplier",
            RUSAK: "Rusak/cacat",
            OPNAME_MASUK: "Opname - penambahan",
            OPNAME_KELUAR: "Opname - pengurangan",
            OPNAME_MASUK_BAHAN: "Opname bahan - penambahan",
            OPNAME_KELUAR_BAHAN: "Opname bahan - pengurangan",
            SALDO_AWAL: "Saldo awal",
            PENILAIAN_AWAL: "Penilaian saldo awal",
            RETUR_PELANGGAN: customerReturnSellable
                ? "Retur pelanggan - layak jual"
                : "Retur pelanggan - cacat"
        };

        return {
            date: transaction.tanggal,
            type: labels[type] || type,
            incoming: quantityIn,
            outgoing: quantityOut,
            value: customerReturn && !customerReturnSellable
                ? 0
                : Number(transaction.nilai_persediaan || 0),
            details: transaction.keterangan || "-",
            fifo: usageDetail || layerDetail || "-"
        };
    }).filter((event) =>
        event.incoming > 0 || event.outgoing > 0 || event.type.startsWith("Retur pelanggan")
    );

    const remainingLayers = layers.filter((layer) => Number(layer.jumlah_sisa) > 0);
    const layerValue = remainingLayers.reduce((sum, layer) =>
        sum + Number(layer.jumlah_sisa) * Number(layer.harga_perolehan_satuan), 0);
    const netChange = events.reduce((sum, event) => sum + event.incoming - event.outgoing, 0);
    const netValueChange = events.reduce((sum, event) => sum
        + (event.incoming > 0 ? event.value : 0)
        - (event.outgoing > 0 ? event.value : 0), 0);
    let balance = Number(item.stok) - netChange;
    let balanceValue = layerValue - netValueChange;
    const rows = [{
        date: "-",
        type: "Saldo awal migrasi",
        incoming: 0,
        outgoing: 0,
        balance: balance,
        value: null,
        balanceValue: balanceValue,
        details: "Saldo sebelum transaksi tercatat",
        fifo: "Saldo sebelum transaksi tercatat"
    }];
    events.forEach((event) => {
        balance += event.incoming - event.outgoing;
        balanceValue += (event.incoming > 0 ? event.value : 0)
            - (event.outgoing > 0 ? event.value : 0);
        rows.push({ ...event, balance: balance, balanceValue: balanceValue });
    });
    body.innerHTML = rows.map((row) => `
        <tr>
            <td>${escapeHTML(row.date)}</td><td>${escapeHTML(row.type)}</td>
            <td>${row.incoming || "-"}</td><td>${row.outgoing || "-"}</td>
            <td>${row.balance ?? "-"}</td>
            <td>${row.value === null ? "-" : formatRupiah(row.value)}</td>
            <td>${formatRupiah(row.balanceValue)}</td>
            <td title="${escapeHTML(row.details)}">${escapeHTML(row.fifo)}</td>
        </tr>
    `).join("");

    const layerText = remainingLayers.length
        ? remainingLayers.map((layer) => `${layer.jumlah_sisa} ${selected.type === "bahan" ? item.satuan : "pcs"} × ${formatRupiah(layer.harga_perolehan_satuan)} (${layer.tanggal}, ${layer.metode_asal})`).join("; ")
        : "Tidak ada lapisan bernilai yang tersisa.";
    const itemName = getInventoryItemLabel(item, selected.type);
    const unit = selected.type === "bahan" ? item.satuan : "pcs";
    document.getElementById("kartuLapisanRingkasan").textContent =
        `${itemName}: ${formatDashboardQuantity(item.stok)} ${unit}. Nilai lapisan FIFO tersisa ${formatRupiah(layerValue)}. Lapisan tertua digunakan lebih dahulu: ${layerText}`;
}

function getTodayDateString() {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, "0");
    const day = String(today.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function getNextCatalogCode(prefix, items, codeField) {
    const existingCodes = new Set(
        items.map(function (item) {
            return String(item[codeField] || "").toUpperCase();
        })
    );
    const codePattern = new RegExp(`^${prefix}(\\d+)$`, "i");
    let nextNumber = 1;

    items.forEach(function (item) {
        const match = String(item[codeField] || "").match(codePattern);
        if (match) {
            nextNumber = Math.max(nextNumber, Number(match[1]) + 1);
        }
    });

    let code = `${prefix}${String(nextNumber).padStart(3, "0")}`;
    while (existingCodes.has(code.toUpperCase())) {
        nextNumber += 1;
        code = `${prefix}${String(nextNumber).padStart(3, "0")}`;
    }

    return code;
}



function getProductCodePrefix(category, name) {
    const description = `${category || ""} ${name || ""}`.toLocaleLowerCase("id-ID");
    if (/\bhijab\b/.test(description)) {
        return "HJ";
    }
    if (/\bdress\b/.test(description)) {
        return "DR";
    }
    if (/\bgaun\b/.test(description)) {
        return "GN";
    }
    const clothingGroup = getClothingGroup({ kategori: category, nama_barang: name });
    if (clothingGroup === "Atasan") {
        return "AT";
    }
    if (clothingGroup === "Bawahan") {
        return "BW";
    }
    return null;
}

async function fetchAllSupabaseRows(query) {
    const pageSize = 1000;
    const rows = [];
    for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await query.range(offset, offset + pageSize - 1);
        if (error) throw error;
        const page = data || [];
        rows.push(...page);
        if (page.length < pageSize) return rows;
    }
}

async function suggestCatalogCode(prefix, inputId, table, codeField) {
    const requestId = ++catalogCodeSuggestionRequest;
    const input = document.getElementById(inputId);
    input.value = "";

    if (!prefix) {
        return;
    }

    try {
        const { data, error } = await supabaseClient
            .from(table)
            .select(codeField);
        if (error) {
            throw error;
        }

        if (requestId === catalogCodeSuggestionRequest) {
            input.value = getNextCatalogCode(prefix, data || [], codeField);
        }
    } catch (error) {
        console.error("Gagal membuat saran kode katalog:", error);
        if (requestId === catalogCodeSuggestionRequest) {
            showNotification("Kode otomatis tidak dapat dibuat. Periksa koneksi lalu coba lagi.", "error");
        }
    }
}

async function loadAccountingReport() {
    const from = document.getElementById("laporanDari").value;
    const through = document.getElementById("laporanSampai").value;
    const journalBody = document.getElementById("tabelJurnal");
    const warning = document.getElementById("laporanPeringatan");
    const exportButton = document.getElementById("eksporLaporanButton");
    currentAccountingReport = null;
    exportButton.disabled = true;

    if (!from || !through || from > through) {
        showNotification("Rentang tanggal laporan tidak valid.", "warning");
        return;
    }

    try {
        const [transactions, journal, products, layers] = await Promise.all([
            fetchAllSupabaseRows(supabaseClient.from("transaksi")
                .select("id_transaksi, id_konversi, tanggal, jenis_transaksi, id_barang, id_bahan, jumlah, kondisi_retur, nilai_persediaan, nilai_penjualan, nilai_refund")),
            fetchAllSupabaseRows(supabaseClient.from("jurnal_umum")
                .select("id_transaksi, tanggal, akun, debit, kredit, keterangan")
                .gte("tanggal", from)
                .lte("tanggal", through)
                .order("tanggal", { ascending: true })
                .order("id_jurnal", { ascending: true })),
            fetchAllSupabaseRows(supabaseClient.from("barang_jadi")
                .select("id_barang, kode_barang, nama_barang, kategori, ukuran, warna, harga_jual, stok")
                .order("nama_barang", { ascending: true })),
            fetchAllSupabaseRows(supabaseClient.from("lapisan_persediaan_fifo")
                .select("id_lapisan, tanggal, id_barang, id_bahan, jumlah_sisa, harga_perolehan_satuan")
                .gt("jumlah_sisa", 0)
                .order("tanggal", { ascending: true })
                .order("id_lapisan", { ascending: true }))
        ]);
        const materials = await fetchAllSupabaseRows(supabaseClient.from("bahan_baku")
            .select("id_bahan, kode_bahan, nama_bahan, jenis_bahan, satuan, stok")
            .order("nama_bahan", { ascending: true }));

        const periodTransactions = transactions.filter((item) =>
            item.tanggal >= from && item.tanggal <= through
        );
        const finishedGoodsTransactions = (items) => items.filter((item) => item.id_barang !== null);
        const rawMaterialTransactions = (items) => items.filter((item) => item.id_bahan !== null);
        const finishedGoodsPeriod = finishedGoodsTransactions(periodTransactions);
        const rawMaterialPeriod = rawMaterialTransactions(periodTransactions);
        const sales = finishedGoodsPeriod.reduce((sum, item) => {
            if (item.jenis_transaksi === "KELUAR") {
                return sum + Number(item.nilai_penjualan || 0);
            }
            if (item.jenis_transaksi === "RETUR_PELANGGAN") {
                return sum - Number(item.nilai_refund || 0);
            }
            return sum;
        }, 0);
        const refunds = finishedGoodsPeriod
            .filter((item) => item.jenis_transaksi === "RETUR_PELANGGAN")
            .reduce((sum, item) => sum + Number(item.nilai_refund || 0), 0);
        const hpp = finishedGoodsPeriod.reduce((sum, item) => {
            if (item.jenis_transaksi === "KELUAR") {
                return sum + Number(item.nilai_persediaan || 0);
            }
            if (item.jenis_transaksi === "RETUR_PELANGGAN" && item.kondisi_retur === "LAYAK_JUAL") {
                return sum - Number(item.nilai_persediaan || 0);
            }
            return sum;
        }, 0);
        const purchases = finishedGoodsPeriod
            .filter((item) => ["MASUK_BARANG", "MASUK_INTERNAL"].includes(item.jenis_transaksi))
            .reduce((sum, item) => sum + Number(item.nilai_persediaan || 0), 0);
        const adjustmentTransactions = finishedGoodsPeriod.filter((item) =>
            ["OPNAME_MASUK", "OPNAME_KELUAR"].includes(item.jenis_transaksi)
        );
        const adjustments = adjustmentTransactions.reduce((sum, item) =>
            sum + (item.jenis_transaksi === "OPNAME_MASUK"
                ? Number(item.nilai_persediaan || 0)
                : -Number(item.nilai_persediaan || 0)), 0);
        const currentInventoryValue = layers.reduce((sum, layer) =>
            sum + Number(layer.jumlah_sisa) * Number(layer.harga_perolehan_satuan), 0);
        const finishedGoodsMovement = (item) => {
            const value = Number(item.nilai_persediaan || 0);
            if (["MASUK_BARANG", "MASUK_INTERNAL", "OPNAME_MASUK", "SALDO_AWAL", "PENILAIAN_AWAL"].includes(item.jenis_transaksi)) {
                return value;
            }
            if (item.jenis_transaksi === "RETUR_PELANGGAN" && item.kondisi_retur === "LAYAK_JUAL") {
                return value;
            }
            if (["KELUAR", "RUSAK", "OPNAME_KELUAR", "RETUR_SUPPLIER"].includes(item.jenis_transaksi)) {
                return -value;
            }
            return 0;
        };
        const rawMaterialMovement = (item) => {
            const value = Number(item.nilai_persediaan || 0);
            if (["MASUK", "OPNAME_MASUK_BAHAN", "SALDO_AWAL", "PENILAIAN_AWAL"].includes(item.jenis_transaksi)) {
                return value;
            }
            if (["BAHAN_KELUAR", "OPNAME_KELUAR_BAHAN"].includes(item.jenis_transaksi)) {
                return -value;
            }
            return 0;
        };
        const finishedGoodsLayers = layers.filter((layer) => layer.id_barang !== null);
        const rawMaterialLayers = layers.filter((layer) => layer.id_bahan !== null);
        const finishedGoodsCurrentValue = finishedGoodsLayers.reduce((sum, layer) =>
            sum + Number(layer.jumlah_sisa) * Number(layer.harga_perolehan_satuan), 0);
        const rawMaterialCurrentValue = rawMaterialLayers.reduce((sum, layer) =>
            sum + Number(layer.jumlah_sisa) * Number(layer.harga_perolehan_satuan), 0);
        const openingInventory = finishedGoodsCurrentValue - finishedGoodsTransactions(transactions)
            .filter((item) => item.tanggal >= from)
            .reduce((sum, item) => sum + finishedGoodsMovement(item), 0);
        const endingInventory = finishedGoodsCurrentValue - finishedGoodsTransactions(transactions)
            .filter((item) => item.tanggal > through)
            .reduce((sum, item) => sum + finishedGoodsMovement(item), 0);
        const rawMaterialOpening = rawMaterialCurrentValue - rawMaterialTransactions(transactions)
            .filter((item) => item.tanggal >= from)
            .reduce((sum, item) => sum + rawMaterialMovement(item), 0);
        const rawMaterialEnding = rawMaterialCurrentValue - rawMaterialTransactions(transactions)
            .filter((item) => item.tanggal > through)
            .reduce((sum, item) => sum + rawMaterialMovement(item), 0);
        const rawMaterialPurchases = rawMaterialPeriod
            .filter((item) => item.jenis_transaksi === "MASUK")
            .reduce((sum, item) => sum + Number(item.nilai_persediaan || 0), 0);
        const rawMaterialAdjustments = rawMaterialPeriod
            .filter((item) => ["OPNAME_MASUK_BAHAN", "OPNAME_KELUAR_BAHAN"].includes(item.jenis_transaksi))
            .reduce((sum, item) => sum + (item.jenis_transaksi === "OPNAME_MASUK_BAHAN"
                ? Number(item.nilai_persediaan || 0)
                : -Number(item.nilai_persediaan || 0)), 0);
        const rawMaterialUsage = rawMaterialPeriod
            .filter((item) => item.jenis_transaksi === "BAHAN_KELUAR" && !item.id_konversi)
            .reduce((sum, item) => sum + Number(item.nilai_persediaan || 0), 0);
        const rawMaterialConversion = rawMaterialPeriod
            .filter((item) => item.jenis_transaksi === "BAHAN_KELUAR" && item.id_konversi)
            .reduce((sum, item) => sum + Number(item.nilai_persediaan || 0), 0);
        const rawMaterialReconciliation = rawMaterialOpening + rawMaterialPurchases
            + rawMaterialAdjustments - rawMaterialEnding;
        const rawMaterialOutflow = rawMaterialUsage + rawMaterialConversion;
        const finishedGoodsReconciliation = openingInventory + purchases
            + adjustments - endingInventory;
        const finishedGoodsOtherOutflow = finishedGoodsPeriod
            .filter((item) => ["RUSAK", "RETUR_SUPPLIER"].includes(item.jenis_transaksi))
            .reduce((sum, item) => sum + Number(item.nilai_persediaan || 0), 0);
        const finishedGoodsExpectedOutflow = hpp + finishedGoodsOtherOutflow;
        const layerTotals = new Map();
        layers.forEach((layer) => {
            const key = layer.id_bahan !== null
                ? `bahan-${layer.id_bahan}`
                : `barang-${layer.id_barang}`;
            const current = layerTotals.get(key) || 0;
            layerTotals.set(
                key,
                current + Number(layer.jumlah_sisa) * Number(layer.harga_perolehan_satuan)
            );
        });
        const inventoryItems = products.map((item) => {
            const stock = Number(item.stok);
            const value = layerTotals.get(`barang-${item.id_barang}`) || 0;
            return {
                type: "Barang Jadi",
                code: item.kode_barang,
                name: `${item.nama_barang} / ${item.warna || "-"} / ${item.ukuran || "-"}`,
                category: item.kategori || "-",
                unit: "pcs",
                salePrice: Number(item.harga_jual || 0),
                stock: stock,
                unitCost: stock > 0 ? value / stock : 0,
                value: value
            };
        });
        const rawMaterialInventoryItems = materials.map((item) => {
            const stock = Number(item.stok || 0);
            const value = layerTotals.get(`bahan-${item.id_bahan}`) || 0;
            return {
                type: "Bahan Baku",
                code: item.kode_bahan,
                name: item.nama_bahan,
                category: item.jenis_bahan || "-",
                unit: item.satuan,
                stock: stock,
                unitCost: stock > 0 ? value / stock : 0,
                value: value,
                salePrice: null
            };
        });
        const allInventoryItems = rawMaterialInventoryItems.concat(inventoryItems);
        const unvaluedItems = allInventoryItems.filter(
            (item) => item.stock > 0 && item.value <= 0
        );
        const legacySales = finishedGoodsPeriod.filter(
            (item) => item.jenis_transaksi === "KELUAR" && Number(item.nilai_penjualan || 0) <= 0
        ).length;
        const totalDebit = journal.reduce((sum, item) => sum + Number(item.debit || 0), 0);
        const totalCredit = journal.reduce((sum, item) => sum + Number(item.kredit || 0), 0);

        document.getElementById("laporanPenjualan").textContent = formatRupiah(sales);
        document.getElementById("laporanHpp").textContent = formatRupiah(hpp);
        document.getElementById("laporanLabaKotor").textContent = formatRupiah(sales - hpp);
        document.getElementById("laporanPersediaanAwal").textContent = formatRupiah(openingInventory);
        document.getElementById("laporanPembelian").textContent = formatRupiah(purchases);
        document.getElementById("laporanPenyesuaian").textContent = formatRupiah(adjustments);
        document.getElementById("laporanNilaiPersediaan").textContent = formatRupiah(endingInventory);
        document.getElementById("laporanBahanAwal").textContent = formatRupiah(rawMaterialOpening);
        document.getElementById("laporanPembelianBahan").textContent = formatRupiah(rawMaterialPurchases);
        document.getElementById("laporanPenyesuaianBahan").textContent = formatRupiah(rawMaterialAdjustments);
        document.getElementById("laporanBahanAkhir").textContent = formatRupiah(rawMaterialEnding);
        document.getElementById("laporanPemakaianBahan").textContent = formatRupiah(rawMaterialUsage);
        document.getElementById("laporanKonversiBahan").textContent = formatRupiah(rawMaterialConversion);
        document.getElementById("nilaiPersediaanBahanBaku").textContent = formatRupiah(rawMaterialCurrentValue);
        document.getElementById("nilaiPersediaanBarangJadi").textContent = formatRupiah(finishedGoodsCurrentValue);
        document.getElementById("totalDebit").textContent = formatRupiah(totalDebit);
        document.getElementById("totalKredit").textContent = formatRupiah(totalCredit);
        currentAccountingReport = {
            from: from,
            through: through,
            sales: sales,
            refunds: refunds,
            hpp: hpp,
            grossProfit: sales - hpp,
            openingInventory: openingInventory,
            purchases: purchases,
            adjustments: adjustments,
            endingInventory: endingInventory,
            finishedGoodsReconciliation: finishedGoodsReconciliation,
            finishedGoodsExpectedOutflow: finishedGoodsExpectedOutflow,
            rawMaterialOpening: rawMaterialOpening,
            rawMaterialPurchases: rawMaterialPurchases,
            rawMaterialAdjustments: rawMaterialAdjustments,
            rawMaterialEnding: rawMaterialEnding,
            rawMaterialUsage: rawMaterialUsage,
            rawMaterialConversion: rawMaterialConversion,
            rawMaterialOutflow: rawMaterialOutflow,
            rawMaterialReconciliation: rawMaterialReconciliation,
            totalDebit: totalDebit,
            totalCredit: totalCredit,
            inventoryItems: allInventoryItems,
            journal: journal
        };
        exportButton.disabled = false;

        const warnings = [];
        if (unvaluedItems.length) {
            warnings.push(
                `Stok tanpa nilai: ${unvaluedItems.map((item) => item.name).join(", ")}. Catat HPP untuk lapisan stok sebelum penjualan.`
            );
        }
        if (legacySales) {
            warnings.push(`${legacySales} transaksi penjualan lama belum memiliki nilai penjualan/HPP, sehingga laba kotor periode ini belum lengkap.`);
        }
        if (Math.abs(totalDebit - totalCredit) > 0.01) {
            warnings.push("Total debit dan kredit jurnal tidak seimbang. Periksa transaksi periode ini.");
        }
        if (Math.abs(rawMaterialOutflow - rawMaterialReconciliation) > 0.01) {
            warnings.push("Rekonsiliasi bahan baku berbeda dari pengeluaran FIFO aktual dan bahan yang dipindahkan ke barang jadi. Periksa saldo awal, pembelian, dan penyesuaian stock opname periode ini.");
        }
        if (Math.abs(finishedGoodsReconciliation - finishedGoodsExpectedOutflow) > 0.01) {
            warnings.push("Rekonsiliasi FIFO barang jadi berbeda dari HPP penjualan dan pengeluaran non-penjualan. Periksa mutasi, retur, kerusakan, serta lapisan FIFO pada periode ini.");
        }
        if (openingInventory < -0.01 || endingInventory < -0.01) {
            warnings.push("Saldo persediaan historis bernilai negatif. Periksa transaksi bertanggal mundur dan saldo awal.");
        }
        warning.hidden = warnings.length === 0;
        warning.textContent = warnings.join(" ");

        let currentTransactionId = null;
        let transactionGroupIndex = -1;
        journalBody.innerHTML = journal.length
            ? journal.map((item) => {
                if (item.id_transaksi !== currentTransactionId) {
                    currentTransactionId = item.id_transaksi;
                    transactionGroupIndex += 1;
                }
                const rowClass = transactionGroupIndex % 2 === 0
                    ? "journal-entry-start"
                    : "journal-entry-counterpart";

                return `
                    <tr class="${rowClass}">
                        <td>${escapeHTML(item.tanggal)}</td>
                        <td>${escapeHTML(item.akun)}</td>
                        <td>${escapeHTML(item.keterangan || "-")}</td>
                        <td>${formatRupiah(item.debit)}</td>
                        <td>${formatRupiah(item.kredit)}</td>
                    </tr>
                `;
            }).join("")
            : '<tr><td colspan="5" class="empty-data">Belum ada jurnal pada periode ini.</td></tr>';
    } catch (error) {
        console.error("Gagal memuat laporan akuntansi:", error);
        showNotification(error.message || "Gagal memuat laporan akuntansi.", "error");
    }
}

async function exportAccountingReport() {
    if (!currentAccountingReport) {
        showNotification("Tampilkan laporan terlebih dahulu sebelum mengekspor.", "warning");
        return;
    }

    if (!window.ExcelJS) {
        showNotification("Fitur ekspor Excel belum tersedia. Muat ulang halaman saat tersambung ke internet.", "error");
        return;
    }

    const report = currentAccountingReport;
    const exportButton = document.getElementById("eksporLaporanButton");
    exportButton.disabled = true;

    try {
        const workbook = new ExcelJS.Workbook();
        workbook.creator = "Fadilah Boutique";
        workbook.created = new Date();
        workbook.subject = "Laporan persediaan dan akuntansi";
        workbook.title = `Laporan HPP ${report.from} - ${report.through}`;

        const colors = {
            primary: "5C1A2E",
            primaryLight: "F5E6EA",
            gold: "B8935A",
            goldLight: "F5EDE0",
            white: "FFFFFF",
            text: "29231F",
            border: "E8E0D4"
        };
        const currencyFormat = '"Rp" #,##0.00;[Red]("Rp" #,##0.00);-';
        const numberFormat = '#,##0.##;[Red](#,##0.##);-';
        const period = `Periode: ${report.from} s.d. ${report.through}`;

        function styleTitle(worksheet, lastColumn, subtitle) {
            worksheet.mergeCells(1, 1, 1, lastColumn);
            worksheet.getCell(1, 1).value = "FADILAH BOUTIQUE";
            worksheet.getCell(1, 1).font = {
                name: "Arial",
                size: 16,
                bold: true,
                color: { argb: colors.white }
            };
            worksheet.getCell(1, 1).fill = {
                type: "pattern",
                pattern: "solid",
                fgColor: { argb: colors.primary }
            };
            worksheet.getCell(1, 1).alignment = { vertical: "middle" };
            worksheet.getRow(1).height = 30;

            worksheet.mergeCells(2, 1, 2, lastColumn);
            worksheet.getCell(2, 1).value = subtitle;
            worksheet.getCell(2, 1).font = {
                name: "Arial",
                size: 11,
                italic: true,
                color: { argb: colors.text }
            };
            worksheet.getRow(2).height = 22;
        }

        function styleSection(cell) {
            cell.font = {
                name: "Arial",
                size: 11,
                bold: true,
                color: { argb: colors.white }
            };
            cell.fill = {
                type: "pattern",
                pattern: "solid",
                fgColor: { argb: colors.primary }
            };
            cell.alignment = { vertical: "middle" };
        }

        function styleTableHeader(row) {
            row.height = 24;
            row.eachCell({ includeEmpty: true }, function (cell) {
                cell.font = {
                    name: "Arial",
                    size: 10,
                    bold: true,
                    color: { argb: colors.primary }
                };
                cell.fill = {
                    type: "pattern",
                    pattern: "solid",
                    fgColor: { argb: colors.goldLight }
                };
                cell.border = {
                    bottom: { style: "medium", color: { argb: colors.gold } }
                };
                cell.alignment = { vertical: "middle", wrapText: true };
            });
        }

        function styleDataRows(worksheet, firstRow, lastRow, lastColumn) {
            for (let rowNumber = firstRow; rowNumber <= lastRow; rowNumber += 1) {
                const row = worksheet.getRow(rowNumber);
                row.height = 21;
                for (let column = 1; column <= lastColumn; column += 1) {
                    const cell = row.getCell(column);
                    cell.font = { name: "Arial", size: 10, color: { argb: colors.text } };
                    cell.border = {
                        bottom: { style: "hair", color: { argb: colors.border } }
                    };
                    cell.fill = {
                        type: "pattern",
                        pattern: "solid",
                        fgColor: {
                            argb: rowNumber % 2 === firstRow % 2 ? colors.white : "FAF7F2"
                        }
                    };
                }
            }
        }

        const summary = workbook.addWorksheet("Ringkasan", {
            properties: { tabColor: colors.primary },
            pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1 }
        });
        summary.columns = [
            { width: 38 },
            { width: 24 }
        ];
        styleTitle(summary, 2, `LAPORAN AKUNTANSI  |  ${period}`);
        summary.mergeCells("A4:B4");
        summary.getCell("A4").value = "RINGKASAN KEUANGAN";
        styleSection(summary.getCell("A4"));
        summary.getCell("B4").fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: colors.primary }
        };

        [
            ["Biaya Pemakaian Bahan Baku (FIFO)", report.rawMaterialUsage],
            ["Bahan Baku Ditransfer ke Barang Jadi", report.rawMaterialConversion],
            ["Persediaan Awal Bahan Baku", report.rawMaterialOpening],
            ["Pembelian Bahan Baku", report.rawMaterialPurchases],
            ["Penyesuaian Bahan Baku (Net)", report.rawMaterialAdjustments],
            ["Persediaan Akhir Bahan Baku", report.rawMaterialEnding],
            ["Penjualan Bersih Setelah Retur", report.sales],
            ["HPP Aktual Barang Jadi (FIFO)", report.hpp],
            ["Laba Kotor Aktual Barang Jadi", report.grossProfit],
            ["Persediaan Awal Barang Jadi", report.openingInventory],
            ["Barang Jadi Masuk", report.purchases],
            ["Penyesuaian Barang Jadi (Net)", report.adjustments],
            ["Persediaan Akhir Barang Jadi", report.endingInventory],
            ["Rekonsiliasi Barang Jadi (FIFO)", report.finishedGoodsReconciliation],
            ["Refund Pelanggan", report.refunds],
            ["Total Debit", report.totalDebit],
            ["Total Kredit", report.totalCredit]
        ].forEach(function (item) {
            summary.addRow(item);
        });
        styleDataRows(summary, 5, 21, 2);
        for (let rowNumber = 5; rowNumber <= 21; rowNumber += 1) {
            summary.getCell(rowNumber, 2).numFmt = currencyFormat;
            summary.getCell(rowNumber, 2).alignment = { horizontal: "right" };
        }
        summary.getRow(13).font = { name: "Arial", size: 10, bold: true, color: { argb: colors.primary } };
        summary.getRow(13).getCell(2).numFmt = currencyFormat;
        summary.getRow(13).getCell(2).fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: colors.primaryLight }
        };
        summary.views = [{ state: "frozen", ySplit: 4 }];
        summary.printOptions = { horizontalCentered: true };
        summary.pageSetup.printArea = "A1:B21";

        const inventory = workbook.addWorksheet("Rincian Persediaan", {
            properties: { tabColor: colors.gold },
            pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1 }
        });
        inventory.columns = [
            { header: "Jenis", key: "type", width: 18 },
            { header: "SKU", key: "code", width: 18 },
            { header: "Nama Item", key: "name", width: 30 },
            { header: "Kategori / Varian", key: "category", width: 28 },
            { header: "Stok", key: "stock", width: 14 },
            { header: "Satuan", key: "unit", width: 14 },
            { header: "HPP Rata-rata (Rp)", key: "unitCost", width: 22 },
            { header: "Nilai Persediaan (Rp)", key: "value", width: 24 },
            { header: "Harga Jual (Rp)", key: "salePrice", width: 22 }
        ];
        styleTitle(inventory, 9, `RINCIAN PERSEDIAAN  |  ${period}`);
        inventory.getRow(4).values = inventory.columns.map((column) => column.header);
        styleTableHeader(inventory.getRow(4));
        report.inventoryItems.forEach(function (item) {
            inventory.addRow({
                type: item.type,
                code: item.code,
                name: item.name,
                category: item.category,
                stock: item.stock,
                unit: item.unit,
                unitCost: item.unitCost,
                value: item.value,
                salePrice: item.salePrice
            });
        });
        const inventoryTotalRow = inventory.addRow([
            "TOTAL NILAI PERSEDIAAN", "", "", "", "", "", "",
            report.inventoryItems.reduce((sum, item) => sum + item.value, 0),
            ""
        ]);
        if (inventoryTotalRow.number > 5) {
            styleDataRows(inventory, 5, inventoryTotalRow.number - 1, 9);
        }
        for (let rowNumber = 5; rowNumber <= inventoryTotalRow.number; rowNumber += 1) {
            inventory.getCell(rowNumber, 5).numFmt = numberFormat;
            [7, 8, 9].forEach((column) => {
                inventory.getCell(rowNumber, column).numFmt = currencyFormat;
                inventory.getCell(rowNumber, column).alignment = { horizontal: "right" };
            });
        }
        inventoryTotalRow.font = { name: "Arial", size: 10, bold: true, color: { argb: colors.primary } };
        inventoryTotalRow.eachCell({ includeEmpty: true }, function (cell) {
            cell.font = { name: "Arial", size: 10, bold: true, color: { argb: colors.primary } };
            cell.border = { top: { style: "medium", color: { argb: colors.gold } } };
            cell.fill = {
                type: "pattern",
                pattern: "solid",
                fgColor: { argb: colors.primaryLight }
            };
        });
        inventory.autoFilter = {
            from: { row: 4, column: 1 },
            to: { row: 4 + report.inventoryItems.length, column: 9 }
        };
        inventory.views = [{ state: "frozen", ySplit: 4 }];
        inventory.pageSetup.printTitleRows = "1:4";

        const journal = workbook.addWorksheet("Jurnal Umum", {
            properties: { tabColor: "2D6A4F" },
            pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1 }
        });
        journal.columns = [
            { header: "Tanggal", key: "date", width: 16 },
            { header: "Akun", key: "account", width: 30 },
            { header: "Keterangan", key: "description", width: 52 },
            { header: "Debit (Rp)", key: "debit", width: 22 },
            { header: "Kredit (Rp)", key: "credit", width: 22 }
        ];
        styleTitle(journal, 5, `JURNAL UMUM  |  ${period}`);
        journal.getRow(4).values = journal.columns.map((column) => column.header);
        styleTableHeader(journal.getRow(4));
        report.journal.forEach(function (item) {
            journal.addRow({
                date: item.tanggal,
                account: item.akun,
                description: item.keterangan || "",
                debit: Number(item.debit || 0),
                credit: Number(item.kredit || 0)
            });
        });
        const journalTotalRow = journal.addRow([
            "TOTAL", "", "",
            report.totalDebit,
            report.totalCredit
        ]);
        if (journalTotalRow.number > 5) {
            styleDataRows(journal, 5, journalTotalRow.number - 1, 5);
        }
        for (let rowNumber = 5; rowNumber <= journalTotalRow.number; rowNumber += 1) {
            journal.getCell(rowNumber, 4).numFmt = currencyFormat;
            journal.getCell(rowNumber, 5).numFmt = currencyFormat;
            journal.getCell(rowNumber, 4).alignment = { horizontal: "right" };
            journal.getCell(rowNumber, 5).alignment = { horizontal: "right" };
        }
        journalTotalRow.font = { name: "Arial", size: 10, bold: true, color: { argb: colors.primary } };
        journalTotalRow.eachCell({ includeEmpty: true }, function (cell) {
            cell.font = { name: "Arial", size: 10, bold: true, color: { argb: colors.primary } };
            cell.border = { top: { style: "medium", color: { argb: colors.gold } } };
            cell.fill = {
                type: "pattern",
                pattern: "solid",
                fgColor: { argb: colors.primaryLight }
            };
        });
        journal.autoFilter = {
            from: { row: 4, column: 1 },
            to: { row: 4 + report.journal.length, column: 5 }
        };
        journal.views = [{ state: "frozen", ySplit: 4 }];
        journal.pageSetup.printTitleRows = "1:4";

        const fileContents = await workbook.xlsx.writeBuffer();
        const blob = new Blob([fileContents], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `laporan-hpp-${report.from}-${report.through}.xlsx`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(function () {
            URL.revokeObjectURL(url);
        }, 1000);
        showNotification("Laporan Excel berhasil diunduh.", "success");
    } catch (error) {
        console.error("Gagal mengekspor laporan Excel:", error);
        showNotification("Gagal membuat file Excel. Coba muat ulang halaman lalu ekspor kembali.", "error");
    } finally {
        exportButton.disabled = !currentAccountingReport;
    }
}


/* =====================================================
   DASHBOARD
===================================================== */

async function loadDashboard() {
    try {
        const now = new Date();
        const today = formatDateForDatabase(now);
        const monthStart = formatDateForDatabase(new Date(now.getFullYear(), now.getMonth(), 1));
        const sevenDaysAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
        const activityStart = formatDateForDatabase(sevenDaysAgo);
        const [barangResult, layers, transaksiBulanResult, aktivitasResult] = await Promise.all([
            supabaseClient.from("barang_jadi")
                .select("id_barang, nama_barang, kategori, stok, stok_minimum", { count: "exact" })
                .order("nama_barang", { ascending: true }),
            fetchAllSupabaseRows(supabaseClient.from("lapisan_persediaan_fifo")
                .select("jumlah_sisa, harga_perolehan_satuan")
                .gt("jumlah_sisa", 0)),
            supabaseClient.from("transaksi")
                .select("jenis_transaksi, jumlah, id_barang, kondisi_retur, nilai_refund, nilai_persediaan, nilai_penjualan, barang_jadi(nama_barang)")
                .gte("tanggal", monthStart)
                .lte("tanggal", today)
                .order("tanggal", { ascending: false }),
            supabaseClient.from("transaksi")
                .select("id_transaksi, id_konversi, tanggal, jenis_transaksi, jumlah, keterangan, barang_jadi(nama_barang), bahan_baku(nama_bahan, satuan)")
                .gte("tanggal", activityStart)
                .lte("tanggal", today)
                .order("tanggal", { ascending: false })
                .order("id_transaksi", { ascending: false })
                .limit(50)
        ]);

        [barangResult, transaksiBulanResult, aktivitasResult].forEach((result) => {
            if (result.error) {
                throw result.error;
            }
        });

        const barang = barangResult.data || [];
        const transaksiBulan = transaksiBulanResult.data || [];
        const aktivitas = aktivitasResult.data || [];
        const stockValue = layers.reduce((sum, layer) =>
            sum + Number(layer.jumlah_sisa) * Number(layer.harga_perolehan_satuan), 0);
        const totalPieces = barang.reduce((sum, item) => sum + Number(item.stok || 0), 0);
        const monthHpp = transaksiBulan.reduce((sum, item) => {
            if (item.jenis_transaksi === "KELUAR") {
                return sum + Number(item.nilai_persediaan || 0);
            }
            if (item.jenis_transaksi === "RETUR_PELANGGAN" && item.kondisi_retur === "LAYAK_JUAL") {
                return sum - Number(item.nilai_persediaan || 0);
            }
            return sum;
        }, 0);

        document.getElementById("totalNilaiAset").textContent = formatRupiah(stockValue);
        document.getElementById("totalPcsTersedia").textContent = totalPieces.toLocaleString("id-ID");
        document.getElementById("dashboardHppBulanIni").textContent = formatRupiah(monthHpp);

        renderDashboardStockChart(barang);
        renderDashboardCategoryChart(barang);
        const lowStockProducts = getLowStockProducts(barang);
        document.getElementById("dashboardLowStockCount").textContent = lowStockProducts.length.toLocaleString("id-ID");
        renderDashboardLowStock(lowStockProducts, barang.length > 0);
        const summary = document.getElementById("dashboardLowStockSummary");
        summary.textContent = lowStockProducts.length
            ? `${lowStockProducts.length} produk mencapai atau berada di bawah batas stok minimum.`
            : "Tidak ada pakaian yang mencapai batas stok minimum.";
        const signature = lowStockProducts.map((item) => `p:${item.id_barang}:${item.stok}`).join("|");
        if (signature !== lastLowStockNotificationSignature) {
            lastLowStockNotificationSignature = signature;
            if (lowStockProducts.length) {
                const names = lowStockProducts.map((item) => `${item.nama_barang}`);
                const visibleNames = names.slice(0, 3).join(", ");
                const remaining = names.length > 3 ? ` dan ${names.length - 3} item lainnya` : "";
                showNotification(`Peringatan stok rendah: ${visibleNames}${remaining}.`, "warning");
            }
        }
        renderDashboardBestSellers(transaksiBulan);
        renderDashboardActivity(aktivitas);
    } catch (error) {
        console.error("Gagal memuat dashboard:", error);
        showNotification("Gagal memuat ringkasan dashboard. Periksa koneksi dan izin data.", "error");
    }
}

function formatDateForDatabase(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function formatDashboardQuantity(value) {
    return Number(value || 0).toLocaleString("id-ID", {
        maximumFractionDigits: 2
    });
}

function renderDashboardStockChart(barang) {
    const container = document.getElementById("dashboardStockChart");
    if (!container) return;

    if (barang.length === 0) {
        container.innerHTML = '<p class="dashboard-empty">Belum ada data pakaian aktif.</p>';
        return;
    }

    const stocks = [...barang]
        .sort((a, b) => Number(b.stok || 0) - Number(a.stok || 0))
        .slice(0, 5);
    const maximum = Math.max(...stocks.map((item) => Number(item.stok || 0)), 1);

    container.innerHTML = stocks.map((item) => {
        const stock = Number(item.stok || 0);
        const width = Math.max(stock > 0 ? 4 : 0, (stock / maximum) * 100);
        return `
            <div class="stock-chart-row">
                <div class="stock-chart-label">
                    <span>${escapeHTML(item.nama_barang)}</span>
                        <strong>${formatDashboardQuantity(stock)} pcs</strong>
                </div>
                    <div class="stock-chart-track" role="img" aria-label="${escapeHTML(item.nama_barang)}: ${formatDashboardQuantity(stock)} pcs">
                    <span style="width:${width}%"></span>
                </div>
            </div>
        `;
    }).join("");
}

function renderDashboardCategoryChart(barang) {
    const container = document.getElementById("dashboardCategoryChart");
    if (!container) return;

    if (barang.length === 0) {
        container.innerHTML = '<p class="dashboard-empty">Belum ada koleksi barang jadi aktif.</p>';
        return;
    }

    const categories = new Map([
        ["Atasan", 0],
        ["Bawahan", 0]
    ]);
    barang.forEach((item) => {
        const category = getClothingGroup(item);
        categories.set(category, (categories.get(category) || 0) + 1);
    });

    const palette = ["#5c1a2e", "#c49863", "#a45b68"];
    let offset = 0;
    const entries = [...categories.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([name, count], index) => {
            const start = offset;
            offset += (count / barang.length) * 100;
            return { name, count, color: palette[index % palette.length], start, end: offset };
        });
    const gradient = entries
        .map((item) => `${item.color} ${item.start}% ${item.end}%`)
        .join(", ");
    const total = entries.reduce((sum, item) => sum + item.count, 0);

    container.innerHTML = `
        <div class="category-chart-layout">
            <div class="category-donut" role="img" aria-label="Komposisi koleksi: ${entries.map((item) => `${item.name} ${item.count}`).join(", ")}" style="background:conic-gradient(${gradient})">
                <span>${total}<small>produk</small></span>
            </div>
            <ul class="category-legend">
                ${entries.map((item) => `
                    <li>
                        <span class="category-swatch" style="--category-color:${item.color}"></span>
                        <span class="category-name">${escapeHTML(item.name)}</span>
                        <strong>${item.count}</strong>
                    </li>
                `).join("")}
            </ul>
        </div>
    `;
}

function getClothingGroup(item) {
    const category = String(item.kategori || "").trim().toLocaleLowerCase("id-ID");
    if (category === "atasan" || category === "bawahan") {
        return category === "atasan" ? "Atasan" : "Bawahan";
    }
    if (category === "dress") return "Dress";
    if (category === "hijab") return "Hijab";

    const description = `${category} ${String(item.nama_barang || "").toLocaleLowerCase("id-ID")}`;
    if (/\b(blouse|blus|jaket|jacket|blazer|outer|vest|kemeja|kaos|tunik|sweater|cardigan|hoodie|atasan)\b/.test(description)) {
        return "Atasan";
    }
    if (/\b(rok|celana|jeans|kulot|legging|shorts|skirt|trouser|pants|bawahan)\b/.test(description)) {
        return "Bawahan";
    }
    return "Lainnya";
}



function getLowStockProducts(barang) {
    return barang
        .filter((item) =>
            Number(item.stok_minimum || 0) > 0 &&
            Number(item.stok || 0) <= Number(item.stok_minimum)
        )
        .sort((a, b) => Number(a.stok || 0) - Number(b.stok || 0));
}

function renderDashboardLowStock(lowStockProducts, hasInventory) {
    const container = document.getElementById("dashboardLowStock");
    if (!container) return;

    if (lowStockProducts.length === 0) {
        container.innerHTML = hasInventory
            ? '<p class="dashboard-empty">Tidak ada stok yang mencapai batas minimum.</p>'
            : '<p class="dashboard-empty">Belum ada persediaan aktif.</p>';
        return;
    }

    container.innerHTML = lowStockProducts.slice(0, 6).map((item) => `
        <div class="dashboard-list-row low-stock-row">
            <span class="dashboard-alert-dot" aria-hidden="true"></span>
            <span class="dashboard-list-name">${escapeHTML(item.nama_barang)} <small>${escapeHTML(item.kode_barang)}</small></span>
            <strong>${formatDashboardQuantity(item.stok)} pcs</strong>
        </div>
    `).join("");
}

function renderDashboardBestSellers(transaksi) {
    const container = document.getElementById("dashboardBestSellers");
    if (!container) return;

    const products = new Map();
    transaksi
        .filter((item) =>
            ["KELUAR", "RETUR_PELANGGAN"].includes(String(item.jenis_transaksi || "").toUpperCase())
            && item.id_barang
        )
        .forEach((item) => {
            const type = String(item.jenis_transaksi || "").toUpperCase();
            const entry = products.get(item.id_barang) || {
                name: item.barang_jadi?.nama_barang || "Barang jadi",
                quantity: 0
            };
            entry.quantity += Number(item.jumlah || 0) * (type === "KELUAR" ? 1 : -1);
            products.set(item.id_barang, entry);
        });

    const bestSellers = [...products.values()]
        .filter((item) => item.quantity > 0)
        .sort((a, b) => b.quantity - a.quantity)
        .slice(0, 5);

    if (bestSellers.length === 0) {
        container.innerHTML = '<p class="dashboard-empty">Belum ada transaksi penjualan bulan ini.</p>';
        return;
    }

    container.innerHTML = bestSellers.map((item, index) => `
        <div class="dashboard-list-row">
            <span class="best-seller-rank">${index + 1}</span>
            <span class="dashboard-list-name">${escapeHTML(item.name)}</span>
            <strong>${formatDashboardQuantity(item.quantity)} unit</strong>
        </div>
    `).join("");
}

function renderDashboardActivity(aktivitas) {
    const container = document.getElementById("dashboardRecentActivity");
    if (!container) return;

    const labels = {
        MASUK: "Pembelian bahan baku",
        BAHAN_KELUAR: "Pemakaian bahan baku",
        KELUAR: "Penjualan",
        SALDO_AWAL: "Saldo awal",
        PENILAIAN_AWAL: "Penilaian stok",
        MASUK_BARANG: "Barang masuk",
        MASUK_INTERNAL: "Barang jadi dari bahan FIFO",
        RETUR_SUPPLIER: "Retur supplier",
        RETUR_PELANGGAN: "Retur pelanggan",
        RUSAK: "Rusak/cacat",
        OPNAME_MASUK: "Opname - tambah",
        OPNAME_KELUAR: "Opname - kurang",
        OPNAME_MASUK_BAHAN: "Opname bahan - tambah",
        OPNAME_KELUAR_BAHAN: "Opname bahan - kurang"
    };

    if (aktivitas.length === 0) {
        container.innerHTML = '<tr><td class="dashboard-empty" colspan="5">Belum ada aktivitas dalam 7 hari terakhir.</td></tr>';
        return;
    }

    container.innerHTML = aktivitas.slice(0, 10).map((item) => {
        const type = String(item.jenis_transaksi || "").toUpperCase();
        const activityLabel = type === "BAHAN_KELUAR" && item.id_konversi
            ? "Bahan untuk barang jadi"
            : labels[type] || type;
        const product = item.barang_jadi?.nama_barang;
        const material = item.bahan_baku?.nama_bahan;
        const itemName = product || material || item.keterangan || "-";
        const unit = item.bahan_baku?.satuan || "pcs";
        const date = item.tanggal
            ? new Date(`${item.tanggal}T00:00:00`).toLocaleDateString("id-ID", {
                day: "2-digit",
                month: "short",
                year: "numeric"
            })
            : "-";
        return `
            <tr>
                <td>${escapeHTML(date)}</td>
                <td><span class="activity-type activity-${type.toLowerCase()}">${escapeHTML(activityLabel)}</span></td>
                <td>${escapeHTML(itemName)}</td>
                <td>${formatDashboardQuantity(item.jumlah)} ${escapeHTML(unit)}</td>
                <td><span class="activity-status">Selesai</span></td>
            </tr>
        `;
    }).join("");
}


/* =====================================================
   BARANG JADI
===================================================== */

async function loadBarangJadi() {

    const {
        data,
        error
    } = await supabaseClient
        .from("barang_jadi")
        .select("*")
        .eq("aktif", true)
        .order("id_barang", {
            ascending: true
        });


    if (error) {

        console.error(
            "Gagal mengambil barang jadi:",
            error
        );

        showNotification(
            "Gagal mengambil data barang jadi.",
            "error"
        );

        return;
    }


    dataBarangJadi = data || [];

    renderBarangJadi();
    populateStockOpnameOptions();
    populateInventoryCardOptions();

}


/* =====================================================
   TAMPILKAN BARANG JADI
===================================================== */

function renderBarangJadi(
    data = dataBarangJadi
) {

    const tabel =
        document.getElementById(
            "tabelBarangJadi"
        );


    if (!tabel) {
        return;
    }


    if (data.length === 0) {

        tabel.innerHTML = `
            <tr>
                <td
                    colspan="10"
                    class="empty-data">
                    Belum ada data barang jadi.
                </td>
            </tr>
        `;

        return;
    }


    tabel.innerHTML = "";


    data.forEach(function (item, index) {

        let stokClass =
            "stok-aman";


        if (Number(item.stok) === 0) {

            stokClass =
                "stok-habis";

        } else if (Number(item.stok) <= Number(item.stok_minimum || 0)) {

            stokClass =
                "stok-sedikit";

        }


        tabel.innerHTML += `

            <tr>

                <td>
                    ${index + 1}
                </td>

                <td>
                    ${escapeHTML(
                        item.kode_barang
                    )}
                </td>

                <td>
                    ${escapeHTML(
                        item.nama_barang
                    )}
                </td>

                <td>
                    ${escapeHTML(
                        item.kategori || "-"
                    )}
                </td>

                <td>
                    ${escapeHTML(
                        item.ukuran || "-"
                    )}
                </td>

                <td>
                    ${escapeHTML(
                        item.warna || "-"
                    )}
                </td>

                <td
                    class="${stokClass}">
                    ${item.stok}
                </td>

                <td>
                    ${Number(item.stok_minimum || 0)}
                </td>

                <td>
                    ${Number(item.harga_jual) > 0
                        ? formatRupiah(item.harga_jual)
                        : "Menunggu stok masuk"}
                </td>

                <td>

                    <button
                        class="btn btn-warning btn-small"
                        onclick="editBarangJadi(${item.id_barang})">

                        Edit

                    </button>


                    <button
                        class="btn btn-danger btn-small"
                        onclick="deleteBarangJadi(${item.id_barang})">

                        Hapus

                    </button>

                </td>

            </tr>

        `;

    });

}

async function loadBahanBaku() {
    const { data, error } = await supabaseClient
        .from("bahan_baku")
        .select("*")
        .eq("aktif", true)
        .order("kode_bahan", { ascending: true });

    if (error) {
        console.error("Gagal mengambil bahan baku:", error);
        showNotification(error.message || "Gagal memuat data bahan baku.", "error");
        return;
    }

    dataBahanBaku = data || [];
    renderBahanBaku();
    createTransactionItemSelect();
    populateStockOpnameOptions();
    populateInventoryCardOptions();
}

function renderBahanBaku(items = dataBahanBaku) {
    const table = document.getElementById("tabelBahanBaku");
    if (!table) return;
    if (items.length === 0) {
        table.innerHTML = '<tr><td colspan="9" class="empty-data">Belum ada data bahan baku.</td></tr>';
        return;
    }

    table.innerHTML = items.map((item, index) => {
        const stock = Number(item.stok || 0);
        const minimum = Number(item.stok_minimum || 0);
        const stockClass = stock === 0
            ? "stok-habis"
            : (minimum > 0 && stock <= minimum ? "stok-sedikit" : "stok-aman");
        return `
            <tr>
                <td>${index + 1}</td>
                <td>${escapeHTML(item.kode_bahan)}</td>
                <td>${escapeHTML(item.nama_bahan)}</td>
                <td>${escapeHTML(item.jenis_bahan || "-")}</td>
                <td class="${stockClass}">${formatDashboardQuantity(stock)}</td>
                <td>${escapeHTML(item.satuan)}</td>
                <td>${formatDashboardQuantity(minimum)}</td>
                <td>${formatRupiah(item.harga_pokok_rata_rata)}</td>
                <td>
                    <button class="btn btn-warning btn-small" type="button" onclick="editBahanBaku(${item.id_bahan})">Edit</button>
                    <button class="btn btn-danger btn-small" type="button" onclick="deleteBahanBaku(${item.id_bahan})">Arsipkan</button>
                </td>
            </tr>
        `;
    }).join("");
}

function openBahanBakuForm() {
    editBahanBakuId = null;
    document.getElementById("bahanBakuForm").reset();
    document.getElementById("stokMinimumBahan").value = "0";
    document.getElementById("bahanBakuFormTitle").textContent = "Tambah Bahan Baku";
    document.getElementById("formBahanBaku").classList.remove("hidden");
    suggestCatalogCode("BB", "kodeBahan", "bahan_baku", "kode_bahan");
}

function closeBahanBakuForm() {
    editBahanBakuId = null;
    document.getElementById("formBahanBaku").classList.add("hidden");
}

function editBahanBaku(id) {
    const item = dataBahanBaku.find((record) => Number(record.id_bahan) === Number(id));
    if (!item) return;

    editBahanBakuId = Number(item.id_bahan);
    document.getElementById("kodeBahan").value = item.kode_bahan || "";
    document.getElementById("namaBahan").value = item.nama_bahan || "";
    document.getElementById("jenisBahan").value = item.jenis_bahan || "";
    document.getElementById("satuanBahan").value = item.satuan || "";
    document.getElementById("stokMinimumBahan").value = item.stok_minimum ?? 0;
    document.getElementById("bahanBakuFormTitle").textContent = "Edit Bahan Baku";
    document.getElementById("formBahanBaku").classList.remove("hidden");
    document.getElementById("formBahanBaku").scrollIntoView({ behavior: "smooth" });
}

async function saveBahanBaku(event) {
    event.preventDefault();
    const isEditing = Boolean(editBahanBakuId);
    const item = {
        kode_bahan: document.getElementById("kodeBahan").value.trim().toUpperCase(),
        nama_bahan: document.getElementById("namaBahan").value.trim(),
        jenis_bahan: document.getElementById("jenisBahan").value.trim() || null,
        satuan: document.getElementById("satuanBahan").value.trim(),
        stok_minimum: Number(document.getElementById("stokMinimumBahan").value)
    };

    if (!item.kode_bahan || !item.nama_bahan || !item.satuan
        || !Number.isFinite(item.stok_minimum) || item.stok_minimum < 0
        || Math.round(item.stok_minimum * 100) !== item.stok_minimum * 100) {
        showNotification("Isi SKU, nama, satuan, dan batas minimum yang valid (maksimal 2 angka desimal).", "warning");
        return;
    }

    try {
        const duplicateQuery = supabaseClient
            .from("bahan_baku")
            .select("id_bahan")
            .eq("kode_bahan", item.kode_bahan);
        if (editBahanBakuId) duplicateQuery.neq("id_bahan", editBahanBakuId);
        const { data: duplicates, error: duplicateError } = await duplicateQuery.limit(1);
        if (duplicateError) throw duplicateError;
        if (duplicates && duplicates.length) {
            showNotification("SKU bahan tersebut sudah digunakan.", "warning");
            return;
        }

        const query = editBahanBakuId
            ? supabaseClient.from("bahan_baku").update(item).eq("id_bahan", editBahanBakuId)
            : supabaseClient.from("bahan_baku").insert([{ ...item, stok: 0, harga_pokok_rata_rata: 0 }]);
        const { error } = await query;
        if (error) throw error;

        closeBahanBakuForm();
        showNotification(
            isEditing
                ? "Master bahan baku berhasil diperbarui."
                : "Bahan baku ditambahkan. Catat kuantitas melalui Transaksi Stok.",
            "success"
        );
        await Promise.all([loadBahanBaku(), loadPersediaan(), loadDashboard()]);
    } catch (error) {
        console.error("Gagal menyimpan bahan baku:", error);
        showNotification(
            error.code === "23505" ? "SKU bahan tersebut sudah digunakan." : error.message || "Gagal menyimpan bahan baku.",
            "error"
        );
    }
}

async function deleteBahanBaku(id) {
    const item = dataBahanBaku.find((record) => Number(record.id_bahan) === Number(id));
    if (!item) return;
    if (Number(item.stok) > 0) {
        showNotification("Bahan baku masih memiliki stok. Catat pemakaian atau opname hingga saldo nol sebelum mengarsipkan.", "warning");
        return;
    }
    if (!confirm("Arsipkan bahan baku ini? Riwayat dan layer stok akan tetap tersimpan.")) return;
    try {
        const { error } = await supabaseClient.from("bahan_baku")
            .update({ aktif: false }).eq("id_bahan", id);
        if (error) throw error;

        showNotification("Bahan baku berhasil diarsipkan.", "success");
        await Promise.all([loadBahanBaku(), loadPersediaan(), loadDashboard()]);
    } catch (error) {
        console.error("Gagal mengarsipkan bahan baku:", error);
        showNotification(error.message || "Gagal mengarsipkan bahan baku.", "error");
    }
}

function searchBahanBaku() {
    const keyword = document.getElementById("searchBahanBaku").value.trim().toLocaleLowerCase("id-ID");
    renderBahanBaku(dataBahanBaku.filter((item) =>
        [item.kode_bahan, item.nama_bahan, item.jenis_bahan, item.satuan]
            .some((value) => String(value || "").toLocaleLowerCase("id-ID").includes(keyword))
    ));
}


/* =====================================================
   FORM BARANG JADI
===================================================== */

function openBarangJadiForm() {

    editBarangJadiId = null;


    document.getElementById(
        "formBarangJadi"
    ).classList.remove("hidden");


    document.getElementById(
        "barangJadiForm"
    ).reset();


    document.getElementById("kodeBarang").value = "";

    document.querySelector(
        "#formBarangJadi h3"
    ).textContent =
        "Tambah Barang";

}


function closeBarangJadiForm() {

    editBarangJadiId = null;

    document.getElementById(
        "formBarangJadi"
    ).classList.add("hidden");

}


/* =====================================================
   SIMPAN BARANG JADI
===================================================== */

async function saveBarangJadi(event) {

    event.preventDefault();

    const kode =
        document.getElementById(
            "kodeBarang"
        ).value.trim();
    const nama =
        document.getElementById(
            "namaBarang"
        ).value.trim();
    const kategori =
        document.getElementById(
            "kategoriBarang"
        ).value.trim();
    const ukuran =
        document.getElementById(
            "ukuranBarang"
        ).value;
    const warna =
        document.getElementById(
            "warnaBarang"
        ).value.trim();
    const harga =
        Number(
            document.getElementById(
                "hargaBarang"
            ).value
        );
    const stokMinimum = Number(document.getElementById("stokMinimumBarang").value);
    if (
        !kode ||
        !nama ||
        !kategori ||
        !ukuran ||
        !warna ||
        !Number.isFinite(harga) ||
        harga < 0 ||
        !Number.isInteger(stokMinimum) ||
        stokMinimum < 0 ||
        !["Dress", "Atasan", "Hijab", "Bawahan"].includes(kategori)
    ) {
        showNotification(
            "Lengkapi data barang jadi, pilih kelompok pakaian, dan pastikan harga tidak negatif.",
            "warning"
        );
        return;
    }

    const duplicateQuery = supabaseClient
        .from("barang_jadi")
        .select("id_barang")
        .ilike("nama_barang", nama)
        .ilike("warna", warna)
        .ilike("ukuran", ukuran);
    if (editBarangJadiId) duplicateQuery.neq("id_barang", editBarangJadiId);
    const { data: duplicateVariants, error: duplicateError } = await duplicateQuery.limit(1);
    if (duplicateError) {
        console.error("Gagal memeriksa SKU varian:", duplicateError);
        showNotification(duplicateError.message || "Gagal memeriksa kombinasi SKU varian.", "error");
        return;
    }
    if (duplicateVariants && duplicateVariants.length) {
        showNotification("Kombinasi nama produk, warna, dan ukuran sudah digunakan.", "warning");
        return;
    }

    if (editBarangJadiId) {
        try {
            const { error } = await supabaseClient
                .from("barang_jadi")
                .update({
                    kode_barang: kode,
                    nama_barang: nama,
                    kategori: kategori,
                    ukuran: ukuran,
                    warna: warna,
                    stok_minimum: stokMinimum
                })
                .eq("id_barang", editBarangJadiId);
            if (error) throw error;

            showNotification("Data barang berhasil diperbarui. Perubahan stok dicatat melalui aktivitas stok.", "success");
        } catch (error) {
            console.error(error);
            showNotification(
                error.code === "23505"
                    ? (error.message && error.message.includes("Kombinasi nama produk")
                        ? "Kombinasi nama produk, warna, dan ukuran sudah digunakan."
                        : "Kode barang sudah digunakan. Masukkan kode lain.")
                    : error.message || "Gagal memperbarui barang jadi.",
                "error"
            );
            return;
        }
    } else {
        try {
            const { error } = await supabaseClient
                .from("barang_jadi")
                .insert([{
                    kode_barang: kode,
                    nama_barang: nama,
                    kategori: kategori,
                    ukuran: ukuran,
                    warna: warna,
                    stok: 0,
                    harga_pokok_rata_rata: 0,
                    harga_jual: 0,
                    stok_minimum: stokMinimum
                }]);
            if (error) throw error;
        } catch (error) {
            console.error(error);
            if (error.code === "23505") {
                showNotification(error.message && error.message.includes("Kombinasi nama produk")
                    ? "Kombinasi nama produk, warna, dan ukuran sudah digunakan."
                    : "Kode barang sudah digunakan. Masukkan kode lain.", "error");
            } else {
                const detailError = [error.message, error.details, error.hint]
                    .filter(Boolean)
                    .join(" ");
                showNotification(detailError || "Gagal menyimpan barang jadi.", "error");
            }
            return;
        }

        showNotification(
            "Data barang berhasil disimpan. Catat kuantitas stok melalui menu Transaksi Stok.",
            "success"
        );
    }

    closeBarangJadiForm();
    await loadBarangJadi();
    await loadPersediaan();
    await loadDashboard();
    createTransactionItemSelect();

}


/* =====================================================
   EDIT BARANG JADI
===================================================== */

async function editBarangJadi(id) {

    const item =
        dataBarangJadi.find(
            function (data) {
                return data.id_barang === id;
            }
        );


    if (!item) {
        return;
    }

    editBarangJadiId = id;


    document.getElementById(
        "formBarangJadi"
    ).classList.remove("hidden");

    document.querySelector(
        "#formBarangJadi h3"
    ).textContent =
        "Edit Barang";


    document.getElementById(
        "kodeBarang"
    ).value =
        item.kode_barang;


    document.getElementById(
        "namaBarang"
    ).value =
        item.nama_barang;


    document.getElementById(
        "kategoriBarang"
    ).value =
        item.kategori || "";


    document.getElementById(
        "ukuranBarang"
    ).value =
        item.ukuran || "";


    document.getElementById(
        "warnaBarang"
    ).value =
        item.warna || "";


    document.getElementById(
        "hargaBarang"
    ).value =
        item.harga_jual;

    document.getElementById("stokMinimumBarang").value = item.stok_minimum ?? 1;

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });

}


/* =====================================================
   HAPUS BARANG JADI
===================================================== */

async function deleteBarangJadi(id) {

    const yakin =
        confirm(
            "Barang tanpa riwayat transaksi akan dihapus. Barang yang punya riwayat transaksi akan diarsipkan agar histori tetap tersimpan. Lanjutkan?"
        );


    if (!yakin) {
        return;
    }


    try {

        const { count, error: historyError } = await supabaseClient
            .from("transaksi")
            .select("id_transaksi", {
                count: "exact",
                head: true
            })
            .eq("id_barang", id);

        if (historyError) {
            throw historyError;
        }

        if (count === null) {
            throw new Error("Tidak dapat memeriksa riwayat transaksi barang.");
        }

        let diarsipkan = count > 0;

        if (diarsipkan) {
            const { error } = await supabaseClient
                .from("barang_jadi")
                .update({ aktif: false })
                .eq("id_barang", id);

            if (error) {
                throw error;
            }
        } else {
            const { error } = await supabaseClient
            .from("barang_jadi")
            .delete()
            .eq("id_barang", id);

            if (error && error.code === "23503") {
                const { error: archiveError } = await supabaseClient
                    .from("barang_jadi")
                    .update({ aktif: false })
                    .eq("id_barang", id);

                if (archiveError) {
                    throw archiveError;
                }

                diarsipkan = true;
            } else if (error) {
                throw error;
            }
        }

        showNotification(
            diarsipkan
                ? "Barang diarsipkan. Riwayat transaksinya tetap tersimpan."
                : "Barang jadi berhasil dihapus.",
            "success"
        );


        await loadBarangJadi();

        await loadPersediaan();

        await loadDashboard();

        createTransactionItemSelect();


    } catch (error) {

        console.error(error);

        showNotification(
            error.message || "Gagal menghapus atau mengarsipkan barang jadi.",
            "error"
        );

    }

}


/* =====================================================
   SEARCH BARANG JADI
===================================================== */

function searchBarangJadi() {

    const keyword =
        document.getElementById(
            "searchBarangJadi"
        ).value
        .toLowerCase()
        .trim();


    const filtered =
        dataBarangJadi.filter(
            function (item) {

                return (

                    item.kode_barang
                        .toLowerCase()
                        .includes(keyword)

                    ||

                    item.nama_barang
                        .toLowerCase()
                        .includes(keyword)

                    ||

                    (
                        item.kategori || ""
                    )
                        .toLowerCase()
                        .includes(keyword)

                    ||

                    (
                        item.warna || ""
                    )
                        .toLowerCase()
                        .includes(keyword)

                );

            }
        );


    renderBarangJadi(filtered);

}


function syncTransactionForm() {
    createTransactionItemSelect();
    populateSupplierOptions();
    syncTransactionQuantity();
    syncTransactionFields();
    syncTransactionItemDetails();
    updateTransactionPreview();
}

function getInternalMaterialUsageRows() {
    return Array.from(document.querySelectorAll(".internal-material-row")).map((row) => ({
        id: row.querySelector(".internal-material-select").value,
        quantity: row.querySelector(".internal-material-per-piece").value
    }));
}

function renderInternalMaterialUsageRows(rows) {
    const container = document.getElementById("internalMaterialUsageRows");
    if (!container) return;

    container.innerHTML = rows.map((row, index) => `
        <div class="internal-material-row form-grid">
            <div class="form-group">
                <label for="internalMaterial${index}">Bahan</label>
                <select id="internalMaterial${index}" class="internal-material-select">
                    <option value="">-- Pilih Bahan --</option>
                    ${dataBahanBaku.map((item) => `
                        <option value="${item.id_bahan}" ${String(item.id_bahan) === String(row.id) ? "selected" : ""}>
                            ${escapeHTML(item.kode_bahan)} — ${escapeHTML(item.nama_bahan)} (${escapeHTML(item.satuan)})
                        </option>
                    `).join("")}
                </select>
            </div>
            <div class="form-group">
                <label for="internalMaterialPerPiece${index}">Takaran per Pcs</label>
                <input id="internalMaterialPerPiece${index}" class="internal-material-per-piece" type="number" min="0.01" step="0.01" value="${escapeHTML(row.quantity)}">
            </div>
            <div class="form-group">
                <label>&nbsp;</label>
                <button class="btn btn-danger btn-small" type="button" onclick="removeInternalMaterialUsageRow(this)">Hapus</button>
            </div>
        </div>
    `).join("");
}

function calculateInternalHppPreview() {
    const quantity = Number(document.getElementById("jumlahTransaksi").value);
    const laborCost = Number(document.getElementById("internalLaborCost").value);
    const overheadCost = Number(document.getElementById("internalOverheadCost").value);
    const marginPercent = Number(document.getElementById("targetGrossMargin").value);
    const rows = getInternalMaterialUsageRows();

    if (!Number.isInteger(quantity) || quantity <= 0
        || !Number.isInteger(laborCost) || laborCost < 0
        || !Number.isInteger(overheadCost) || overheadCost < 0
        || !Number.isFinite(marginPercent) || marginPercent < 0 || marginPercent >= 100) {
        return { error: "Isi jumlah barang, biaya tenaga kerja, overhead, dan margin dengan nilai yang valid." };
    }

    const seenMaterialIds = new Set();
    let totalMaterialCost = 0;
    const materialDetails = [];
    for (const row of rows) {
        const materialId = Number(row.id);
        const amountPerPiece = Number(row.quantity);
        if (!materialId && !row.quantity) continue;
        if (!Number.isInteger(materialId) || !Number.isFinite(amountPerPiece)
            || amountPerPiece <= 0 || Math.round(amountPerPiece * 100) !== amountPerPiece * 100) {
            return { error: "Pilih bahan dan isi takaran per pcs dengan maksimal 2 angka desimal." };
        }
        if (seenMaterialIds.has(materialId)) {
            return { error: "Setiap bahan hanya boleh dipilih sekali; gabungkan takarannya." };
        }
        seenMaterialIds.add(materialId);

        const material = dataBahanBaku.find((item) => Number(item.id_bahan) === materialId);
        const layers = dataFifoLayers
            .filter((layer) => Number(layer.id_bahan) === materialId && Number(layer.jumlah_sisa) > 0);
        let remaining = amountPerPiece * quantity;
        let lineCost = 0;
        for (const layer of layers) {
            if (remaining <= 0) break;
            const consumed = Math.min(remaining, Number(layer.jumlah_sisa));
            lineCost += consumed * Number(layer.harga_perolehan_satuan);
            remaining -= consumed;
        }
        if (remaining > 0.000001) {
            return {
                error: `Stok FIFO ${material ? material.nama_bahan : "bahan"} kurang ${formatDashboardQuantity(remaining)} ${material ? material.satuan : ""}.`
            };
        }
        totalMaterialCost += lineCost;
        materialDetails.push(
            `${material ? material.nama_bahan : "Bahan"}: ${formatDashboardQuantity(amountPerPiece)} × ${quantity} pcs = ${formatRupiah(lineCost / quantity)}/pcs`
        );
    }

    if (!materialDetails.length) {
        return { error: "Tambahkan minimal satu bahan baku beserta takaran per pcs." };
    }

    const materialCostPerPiece = totalMaterialCost / quantity;
    const hppPerPiece = materialCostPerPiece + laborCost + overheadCost;
    const suggestedSalePrice = Math.round(
        (hppPerPiece / (1 - marginPercent / 100)) / 1000
    ) * 1000;
    return {
        materialCostPerPiece: materialCostPerPiece,
        laborCostPerPiece: laborCost,
        overheadCostPerPiece: overheadCost,
        hppPerPiece: hppPerPiece,
        marginPercent: marginPercent,
        suggestedSalePrice: suggestedSalePrice,
        materialDetails: materialDetails
    };
}

function addInternalMaterialUsageRow() {
    const rows = getInternalMaterialUsageRows();
    rows.push({ id: "", quantity: "" });
    renderInternalMaterialUsageRows(rows);
}

function removeInternalMaterialUsageRow(button) {
    const rows = getInternalMaterialUsageRows();
    const index = Array.from(document.querySelectorAll(".internal-material-row"))
        .indexOf(button.closest(".internal-material-row"));
    if (index >= 0) rows.splice(index, 1);
    renderInternalMaterialUsageRows(rows);
    updateTransactionPreview();
}

function syncTransactionQuantity() {
    const type = document.getElementById("jenisTransaksi").value;
    const quantity = document.getElementById("jumlahTransaksi");
    const fractionalQuantity = ["masuk_bahan", "bahan_keluar"].includes(type);
    quantity.min = fractionalQuantity ? "0.01" : "1";
    quantity.step = fractionalQuantity ? "0.01" : "1";
    quantity.removeAttribute("max");
    if (type === "retur_pelanggan") syncCustomerReturnFields();
}

function getRemainingReturnQuantity(sale) {
    const alreadyReturned = dataTransaksi
        .filter((item) =>
            item.jenis_transaksi === "RETUR_PELANGGAN"
            && Number(item.id_transaksi_asal) === Number(sale.id_transaksi)
        )
        .reduce((sum, item) => sum + Number(item.jumlah || 0), 0);
    return Math.max(0, Number(sale.jumlah || 0) - alreadyReturned);
}

function getSaleUnitPrice(sale) {
    const savedUnitPrice = Number(sale.harga_jual_satuan || 0);
    if (savedUnitPrice > 0) return savedUnitPrice;
    const quantity = Number(sale.jumlah || 0);
    return quantity > 0 ? Number(sale.nilai_penjualan || 0) / quantity : 0;
}

function getCustomerReturnRefund(sale, returnQuantity) {
    const previousReturns = dataTransaksi.filter((item) =>
        item.jenis_transaksi === "RETUR_PELANGGAN"
        && Number(item.id_transaksi_asal) === Number(sale.id_transaksi)
    );
    const previouslyReturned = previousReturns.reduce(
        (sum, item) => sum + Number(item.jumlah || 0),
        0
    );
    const previousRefund = previousReturns.reduce(
        (sum, item) => sum + Number(item.nilai_refund || 0),
        0
    );
    const saleQuantity = Number(sale.jumlah || 0);
    const saleTotal = Number(sale.nilai_penjualan || 0);
    if (saleQuantity <= 0 || saleTotal <= 0) return 0;

    const cumulativeRefund = Math.round(
        ((previouslyReturned + returnQuantity) * saleTotal / saleQuantity) * 100
    ) / 100;
    return cumulativeRefund - previousRefund;
}

function populateCustomerReturnOptions() {
    const select = document.getElementById("transaksiAsalRetur");
    if (!select) return;

    const selected = select.value;
    select.innerHTML = '<option value="">-- Pilih Penjualan --</option>';
    dataTransaksi
        .filter((item) => item.jenis_transaksi === "KELUAR" && getRemainingReturnQuantity(item) > 0)
        .forEach((sale) => {
            const product = sale.barang_jadi
                || dataBarangJadi.find((item) => Number(item.id_barang) === Number(sale.id_barang));
            const option = document.createElement("option");
            option.value = String(sale.id_transaksi);
            option.textContent = `${sale.tanggal} — ${product ? product.nama_barang : "Barang"} — sisa ${getRemainingReturnQuantity(sale)} dari ${sale.jumlah} pcs`;
            select.add(option);
        });

    if (Array.from(select.options).some((option) => option.value === selected)) {
        select.value = selected;
    }
    document.getElementById("returSaleEmptyHint").hidden = select.options.length > 1;
}

function syncCustomerReturnFields() {
    const select = document.getElementById("transaksiAsalRetur");
    const quantity = document.getElementById("jumlahTransaksi");
    if (!select || !quantity) return;

    const sale = dataTransaksi.find(
        (item) => Number(item.id_transaksi) === Number(select.value)
            && item.jenis_transaksi === "KELUAR"
    );
    if (!sale) {
        quantity.removeAttribute("max");
        return;
    }

    const remaining = getRemainingReturnQuantity(sale);
    quantity.max = String(remaining);
    if (Number(quantity.value) > remaining) quantity.value = String(remaining);
}

function syncTransactionFields() {
    const type = document.getElementById("jenisTransaksi").value;
    const purchase = ["masuk_barang", "masuk_bahan"].includes(type);
    const isFinishedGoodsPurchase = type === "masuk_barang";
    const materialPurchase = type === "masuk_bahan";
    const internalConversion = type === "masuk_barang"
        && document.getElementById("supplierTransaksi").value === "INTERNAL";
    const sale = type === "keluar";
    const customerReturn = type === "retur_pelanggan";
    const purchasePrice = document.getElementById("hargaPerolehanTransaksi");
    const salePrice = document.getElementById("hargaJualTransaksi");
    const payment = document.getElementById("metodePembayaranTransaksi");
    const quantity = document.getElementById("jumlahTransaksi");
    const picker = document.getElementById("itemTransaksi");
    const selected = parseInventorySelection(picker.value);
    const selectedProduct = selected.type === "barang" ? selected.item : null;

    document.getElementById("hargaPerolehanWrapper").hidden = !purchase || internalConversion;
    document.querySelector('#hargaPerolehanWrapper label').textContent =
        materialPurchase ? "Harga Beli per Satuan (Rp)" : "HPP Pembelian per Pcs (Rp)";
    document.getElementById("hargaJualWrapper").hidden = !sale;
    document.getElementById("metodePembayaranWrapper").hidden =
        !(purchase && !internalConversion || sale || customerReturn);
    document.getElementById("supplierTransactionWrapper").hidden = !purchase;
    document.getElementById("internalMaterialUsageWrapper").hidden = !internalConversion;
    document.getElementById("targetGrossMarginWrapper").hidden = !isFinishedGoodsPurchase;
    document.getElementById("suggestedSalePriceWrapper").hidden = !isFinishedGoodsPurchase;
    document.getElementById("returSaleWrapper").hidden = !customerReturn;
    document.getElementById("namaPelangganReturWrapper").hidden = !customerReturn;
    document.getElementById("kontakPelangganReturWrapper").hidden = !customerReturn;
    document.getElementById("kondisiReturWrapper").hidden = !customerReturn;
    document.getElementById("itemTransactionWrapper").hidden = customerReturn;
    document.querySelector('label[for="supplierTransaksi"]').textContent = "Supplier / Sumber";
    document.querySelector('label[for="metodePembayaranTransaksi"]').textContent =
        customerReturn ? "Metode Refund" : "Metode Pembayaran";

    purchasePrice.required = purchase && !internalConversion;
    salePrice.required = sale;
    salePrice.readOnly = true;
    payment.required = purchase && !internalConversion || sale || customerReturn;
    document.getElementById("targetGrossMargin").required = isFinishedGoodsPurchase;
    document.getElementById("internalLaborCost").required = internalConversion;
    document.getElementById("internalOverheadCost").required = internalConversion;
    document.getElementById("supplierTransaksi").required = purchase;
    document.getElementById("itemTransaksi").required = !customerReturn;
    document.getElementById("transaksiAsalRetur").required = customerReturn;
    document.getElementById("namaPelangganRetur").required = customerReturn;
    document.getElementById("kondisiRetur").required = customerReturn;

    quantity.readOnly = false;
    const selectedUnit = selected.type === "bahan" && selected.item
        ? selected.item.satuan
        : "pcs";
    document.querySelector('label[for="jumlahTransaksi"]').textContent =
        customerReturn
            ? "Jumlah Retur (pcs)"
            : `Jumlah (${selectedUnit})`;
    document.querySelector('label[for="itemTransaksi"]').textContent =
        selected.type === "bahan" ? "SKU Bahan" : "SKU Varian";
    if (sale) salePrice.value = selectedProduct ? selectedProduct.harga_jual || "" : "";
    if (internalConversion && !document.querySelector(".internal-material-row")) {
        renderInternalMaterialUsageRows([{ id: "", quantity: "" }]);
    }
    syncTransactionQuantity();
    if (customerReturn) syncCustomerReturnFields();
    updateTransactionEmptyStates();
}

function syncTransactionItemDetails() {
    const type = document.getElementById("jenisTransaksi").value;
    const picker = document.getElementById("itemTransaksi");
    if (!picker || !picker.value) return;

    if (type === "keluar") {
        const record = parseInventorySelection(picker.value).item;
        if (record) document.getElementById("hargaJualTransaksi").value = record.harga_jual || "";
    }

    updateTransactionPreview();
}

function updateTransactionPreview() {
    const preview = document.getElementById("nilaiTransaksiPreview");
    if (!preview) return;

    const type = document.getElementById("jenisTransaksi").value;
    const quantity = Number(document.getElementById("jumlahTransaksi").value);
    const purchasePrice = Number(document.getElementById("hargaPerolehanTransaksi").value);
    const salePrice = Number(document.getElementById("hargaJualTransaksi").value);
    const picker = document.getElementById("itemTransaksi");
    const selectedItem = parseInventorySelection(picker && picker.value);

    if (!type) {
        preview.textContent = "Pilih jenis transaksi terlebih dahulu. Kolom nilai dan HPP akan muncul setelah jenis transaksi dipilih.";
        return;
    }

    if (type === "masuk_barang" || type === "masuk_bahan") {
        const isInternalConversion = type === "masuk_barang"
            && document.getElementById("supplierTransaksi").value === "INTERNAL";
        if (isInternalConversion) {
            const result = calculateInternalHppPreview();
            const hppInput = document.getElementById("internalHppPerPiece");
            const salePriceInput = document.getElementById("suggestedSalePrice");
            if (result.error) {
                hppInput.value = "";
                salePriceInput.value = "";
                preview.textContent = result.error;
                return;
            }
            hppInput.value = String(Math.round(result.hppPerPiece * 100) / 100);
            salePriceInput.value = String(result.suggestedSalePrice);
            preview.textContent = [
                ...result.materialDetails,
                `Bahan FIFO ${formatRupiah(result.materialCostPerPiece)}/pcs + TKL ${formatRupiah(result.laborCostPerPiece)} + BOP ${formatRupiah(result.overheadCostPerPiece)} = HPP ${formatRupiah(result.hppPerPiece)}/pcs.`,
                `Saran harga jual pada gross margin ${result.marginPercent}%: ${formatRupiah(result.suggestedSalePrice)} (dibulatkan ke ribuan).`
            ].join(" ");
            return;
        }
        if (type === "masuk_barang") {
            const marginPercent = Number(document.getElementById("targetGrossMargin").value);
            const salePriceInput = document.getElementById("suggestedSalePrice");
            if (purchasePrice <= 0 || !Number.isFinite(marginPercent)
                || marginPercent < 0 || marginPercent >= 100) {
                salePriceInput.value = "";
                preview.textContent = "Masukkan HPP pembelian per pcs dan gross margin yang valid untuk melihat saran harga jual.";
                return;
            }
            const suggestedSalePrice = Math.round(
                (purchasePrice / (1 - marginPercent / 100)) / 1000
            ) * 1000;
            salePriceInput.value = String(suggestedSalePrice);
            preview.textContent = `HPP pembelian ${formatRupiah(purchasePrice)}/pcs. Saran harga jual pada gross margin ${marginPercent}%: ${formatRupiah(suggestedSalePrice)} (dibulatkan ke ribuan).`;
            return;
        }
        const amount = quantity * purchasePrice;
        const itemLabel = selectedItem.item
            ? `${selectedItem.item.nama_bahan || selectedItem.item.nama_barang} (${selectedItem.item.satuan || "pcs"})`
            : "persediaan";
        preview.textContent = amount > 0
            ? `Nilai stok masuk: ${formatRupiah(amount)} (${quantity} × ${formatRupiah(purchasePrice)}). ${itemLabel} membentuk layer FIFO baru.`
            : "Pilih supplier, SKU, jumlah, dan harga perolehan per satuan.";
        return;
    } else if (type === "bahan_keluar") {
        preview.textContent = "Biaya pemakaian bahan baku dihitung otomatis dari lapisan FIFO tertua.";
        return;
    } else if (type === "keluar") {
        const revenue = quantity * salePrice;
        if (quantity <= 0 || salePrice <= 0) {
            preview.textContent = "Harga jual diambil dari master barang. HPP dihitung otomatis dari lapisan FIFO saat disimpan.";
            return;
        }

        preview.textContent = [
            `Nominal penjualan: ${formatRupiah(revenue)}`,
            "HPP FIFO dan laba kotor aktual dihitung saat transaksi disimpan."
        ].join(" | ");
        return;
    } else if (type === "retur_pelanggan") {
        const saleId = Number(document.getElementById("transaksiAsalRetur").value);
        const sale = dataTransaksi.find((item) => Number(item.id_transaksi) === saleId);
        const condition = document.getElementById("kondisiRetur").value;
        if (!sale || quantity <= 0 || !condition) {
            preview.textContent = "Pilih penjualan asal, kondisi barang, dan jumlah retur.";
            return;
        }

        const refund = getCustomerReturnRefund(sale, quantity);
        preview.textContent = condition === "LAYAK_JUAL"
            ? `Refund ${formatRupiah(refund)}. Barang layak jual masuk kembali ke stok dengan HPP dari penjualan asal.`
            : `Refund ${formatRupiah(refund)}. Barang cacat tercatat sebagai retur, tetapi tidak menambah stok jual.`;
        return;
    } else if (type === "rusak") {
        preview.textContent = "Nilai pengurangan stok dan jurnal dihitung otomatis dari lapisan FIFO.";
        return;
    }

    preview.textContent = "";
}

function getAutoTransactionDescription() {
    const type = document.getElementById("jenisTransaksi").value;
    const quantity = Number(document.getElementById("jumlahTransaksi").value);
    if (type === "retur_pelanggan") {
        const saleId = Number(document.getElementById("transaksiAsalRetur").value);
        const sale = dataTransaksi.find((item) => Number(item.id_transaksi) === saleId);
        const condition = document.getElementById("kondisiRetur").value;
        const product = sale && (sale.barang_jadi
            || dataBarangJadi.find((item) => Number(item.id_barang) === Number(sale.id_barang)));
        const conditionText = condition === "LAYAK_JUAL" ? "layak jual" : "cacat";
        const customerName = document.getElementById("namaPelangganRetur").value.trim();
        return sale && product
            ? `Retur pelanggan ${customerName}, ${quantity} pcs ${product.nama_barang}; penjualan asal #${sale.id_transaksi}; kondisi ${conditionText}`
            : "";
    }

    const picker = document.getElementById("itemTransaksi");
    const selection = parseInventorySelection(picker && picker.value);
    const record = selection.item;
    if (!type || !record || quantity <= 0) {
        return "";
    }

    const isMaterial = selection.type === "bahan";
    const name = isMaterial ? record.nama_bahan : record.nama_barang;
    const variant = isMaterial ? "" : ` (${record.warna || "-"} / ${record.ukuran || "-"})`;
    const unit = isMaterial ? record.satuan : "pcs";
    const quantityText = Number.isInteger(quantity)
        ? String(quantity)
        : String(quantity).replace(".", ",");
    const itemDescription = `${quantityText} ${unit} ${isMaterial ? record.kode_bahan : record.kode_barang} ${name}${variant}`;
    const paymentLabels = {
        TUNAI: "tunai",
        TRANSFER: "transfer",
        QRIS: "QRIS",
        DEBIT: "kartu debit"
    };
    const selectedSupplier = document.getElementById("supplierTransaksi").selectedOptions[0];
    const supplierName = selectedSupplier && selectedSupplier.value
        ? selectedSupplier.textContent
        : "";
    const payment = paymentLabels[
        document.getElementById("metodePembayaranTransaksi").value
    ];
    const descriptions = {
        masuk_barang: `Stok masuk ${itemDescription}${supplierName ? ` dari ${supplierName}` : ""}`,
        masuk_bahan: `Pembelian bahan baku ${itemDescription}${supplierName ? ` dari ${supplierName}` : ""}`,
        bahan_keluar: `Pemakaian bahan baku ${itemDescription}`,
        keluar: `Penjualan ${quantityText} ${name}${payment ? ` melalui ${payment}` : ""}`,
        rusak: `Barang rusak/cacat ${itemDescription}`,
        opname_masuk: `Opname tambah ${itemDescription}`,
        opname_keluar: `Opname kurang ${itemDescription}`
    };

    return descriptions[type] || "";
}


/* =====================================================
   MEMBUAT PILIHAN BARANG TRANSAKSI
===================================================== */

function createTransactionItemSelect() {
    const existing = document.getElementById("itemTransaksi");
    const type = document.getElementById("jenisTransaksi").value;
    const selection = existing.value;

    existing.innerHTML = '<option value="">-- Pilih Item --</option>';

    if (type !== "retur_pelanggan") {
        if (["masuk_bahan", "bahan_keluar"].includes(type)) {
            dataBahanBaku.forEach((item) => {
                existing.add(new Option(
                    `${item.kode_bahan} - ${item.nama_bahan} (Stok: ${formatDashboardQuantity(item.stok)} ${item.satuan})`,
                    `bahan-${item.id_bahan}`
                ));
            });
        } else {
            dataBarangJadi.forEach((item) => {
                existing.add(new Option(
                    `${item.kode_barang} - ${item.nama_barang} / ${item.warna || "-"} / ${item.ukuran || "-"} (Stok: ${item.stok} pcs)`,
                    `barang-${item.id_barang}`
                ));
            });
        }
    }

    const selectedOption = Array.from(existing.options)
        .find((option) => option.value === selection && !option.disabled);
    if (selection && selectedOption) {
        existing.value = selection;
    }

    updateTransactionEmptyStates();
}

function updateTransactionEmptyStates() {
    const type = document.getElementById("jenisTransaksi").value;
    const itemSelect = document.getElementById("itemTransaksi");
    const itemHint = document.getElementById("itemTransaksiEmptyHint");
    const itemMessage = document.getElementById("itemTransaksiEmptyMessage");
    const addProductButton = document.getElementById("addProductFromTransaction");
    const supplierHint = document.getElementById("supplierTransaksiEmptyHint");
    const hasSelectableItems = itemSelect && Array.from(itemSelect.options)
        .some((option) => option.value && !option.disabled);

    if (itemHint) {
        itemHint.hidden = !type || type === "retur_pelanggan" || hasSelectableItems;
        if (itemMessage) {
            const isMaterial = ["masuk_bahan", "bahan_keluar"].includes(type);
            itemMessage.textContent = isMaterial
                ? "Belum ada bahan baku. Tambahkan bahan terlebih dahulu."
                : "Belum ada SKU varian. Tambahkan produk terlebih dahulu.";
            if (addProductButton) {
                addProductButton.hidden = itemHint.hidden;
                addProductButton.textContent = isMaterial ? "Tambah bahan baku" : "Tambah varian";
                addProductButton.onclick = () => showPage(isMaterial ? "bahan-baku" : "barang-jadi");
            }
        }
    }

    if (supplierHint) {
        const hasSupplierOption = document.getElementById("supplierTransaksi")
            && Array.from(document.getElementById("supplierTransaksi").options)
                .some((option) => option.value
                    && (option.value !== "INTERNAL" || type === "masuk_barang"));
        supplierHint.hidden = !["masuk_barang", "masuk_bahan"].includes(type) || hasSupplierOption;
    }
}


/* =====================================================
   UTILITAS: ESCAPE HTML
===================================================== */

function escapeHTML(value) {

    if (value === null || value === undefined) {
        return "";
    }

    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}


/* =====================================================
   UTILITAS: FORMAT RUPIAH
===================================================== */

function formatRupiah(value) {

    const angka = Number(value) || 0;

    return "Rp " + angka.toLocaleString("id-ID");
}


/* =====================================================
   UTILITAS: NOTIFIKASI
===================================================== */

function showNotification(message, type = "info") {

    const existing = document.querySelector(".notification");

    if (existing) {
        existing.remove();
    }

    const notif = document.createElement("div");

    notif.className = `notification ${type}`;
    notif.setAttribute("role", type === "error" || type === "warning" ? "alert" : "status");
    notif.setAttribute("aria-live", type === "error" || type === "warning" ? "assertive" : "polite");

    notif.textContent = message;

    document.body.appendChild(notif);

    setTimeout(function () {
        notif.remove();
    }, 3000);
}


/* =====================================================
   LOAD TRANSAKSI
===================================================== */

async function loadTransaksi() {

    const {
        data,
        error
    } = await supabaseClient
        .from("transaksi")
        .select(
            "*, barang_jadi(nama_barang, kode_barang, kategori, ukuran, warna), bahan_baku(nama_bahan, kode_bahan, jenis_bahan, satuan)"
        )
        .order("tanggal", {
            ascending: false
        })
        .order("id_transaksi", {
            ascending: false
        });

    if (error) {

        console.error(
            "Gagal mengambil transaksi:",
            error
        );

        showNotification(
            "Gagal mengambil data transaksi.",
            "error"
        );

        return;
    }

    dataTransaksi = data || [];

    populateCustomerReturnOptions();
    syncCustomerReturnFields();
    renderTransaksi();
}


/* =====================================================
   TAMPILKAN TRANSAKSI
===================================================== */

function renderTransaksi(data = dataTransaksi) {

    const tabel = document.getElementById("tabelTransaksi");

    if (!tabel) {
        return;
    }

    if (data.length === 0) {

        tabel.innerHTML = `
            <tr>
                <td colspan="10" class="empty-data">
                    Belum ada transaksi.
                </td>
            </tr>
        `;

        return;
    }

    tabel.innerHTML = "";

    data.forEach(function (item, index) {

        const jenis = (item.jenis_transaksi || "").toLowerCase();

        const statusClass = ["masuk", "masuk_barang", "masuk_internal", "opname_masuk", "opname_masuk_bahan"].includes(jenis)
            || (jenis === "retur_pelanggan" && item.kondisi_retur === "LAYAK_JUAL")
            ? "status-masuk"
            : "status-keluar";
        const namaBarang = item.barang_jadi
            ? `${item.barang_jadi.kode_barang} — ${item.barang_jadi.nama_barang} / ${item.barang_jadi.warna || "-"} / ${item.barang_jadi.ukuran || "-"}`
            : item.bahan_baku
                ? `${item.bahan_baku.kode_bahan} — ${item.bahan_baku.nama_bahan}`
                : "-";
        const typeLabels = {
            masuk: "Pembelian Bahan Baku",
            bahan_keluar: item.id_konversi
                ? "Bahan untuk Barang Jadi"
                : "Pemakaian Bahan Baku",
            masuk_barang: "Stok Masuk",
            masuk_internal: "Stok Masuk Internal",
            keluar: "Penjualan",
            retur_pelanggan: item.kondisi_retur === "LAYAK_JUAL"
                ? "Retur Pelanggan - Layak Jual"
                : "Retur Pelanggan - Cacat",
            rusak: "Rusak/Cacat",
            opname_masuk: "Opname - tambah",
            opname_keluar: "Opname - kurang",
            opname_masuk_bahan: "Opname bahan - tambah",
            opname_keluar_bahan: "Opname bahan - kurang",
            saldo_awal: "Saldo Awal",
            penilaian_awal: "Penilaian Saldo Awal"
        };
        const paymentLabels = {
            TUNAI: "Tunai",
            TRANSFER: "Transfer",
            QRIS: "QRIS",
            DEBIT: "Debit"
        };
        const transactionType = (item.jenis_transaksi || "").toUpperCase();
        const cashAmount = transactionType === "KELUAR"
            ? Number(item.nilai_penjualan || 0)
            : (transactionType === "RETUR_PELANGGAN"
                ? -Number(item.nilai_refund || 0)
                : (["MASUK_BARANG", "MASUK"].includes(transactionType)
                ? Number(item.nilai_persediaan || 0)
                : 0));
        const inventoryValue = ["KELUAR", "SALDO_AWAL", "PENILAIAN_AWAL",
            "MASUK", "MASUK_BARANG", "MASUK_INTERNAL", "BAHAN_KELUAR",
            "RUSAK", "OPNAME_MASUK", "OPNAME_KELUAR",
            "OPNAME_MASUK_BAHAN", "OPNAME_KELUAR_BAHAN"]
            .includes(transactionType)
            ? Number(item.nilai_persediaan || 0)
            : (transactionType === "RETUR_PELANGGAN" && item.kondisi_retur === "LAYAK_JUAL"
                ? Number(item.nilai_persediaan || 0)
                : null);
        const grossProfit = transactionType === "KELUAR" && inventoryValue > 0
            ? cashAmount - inventoryValue
            : (transactionType === "RETUR_PELANGGAN"
                ? cashAmount + Number(item.kondisi_retur === "LAYAK_JUAL" ? item.nilai_persediaan || 0 : 0)
                : null);
        const amountText = (amount) => amount !== 0 ? formatRupiah(amount) : "-";
        const quantityUnit = item.bahan_baku?.satuan || "pcs";

        tabel.innerHTML += `
            <tr>
                <td>${index + 1}</td>
                <td>${escapeHTML(item.tanggal)}</td>
                <td><span class="${statusClass}">${escapeHTML(typeLabels[jenis] || item.jenis_transaksi)}</span></td>
                <td>${escapeHTML(namaBarang)}</td>
                <td>${formatDashboardQuantity(item.jumlah)} ${escapeHTML(quantityUnit)}</td>
                <td>${amountText(cashAmount)}</td>
                <td>${inventoryValue === null
                    ? "-"
                    : (inventoryValue > 0 ? formatRupiah(inventoryValue) : "Belum dihitung")}</td>
                <td>${grossProfit === null ? "-" : formatRupiah(grossProfit)}</td>
                <td>${escapeHTML(paymentLabels[item.metode_pembayaran] || "-")}</td>
                <td>${escapeHTML(item.keterangan || "-")}</td>
            </tr>
        `;

    });

}


/* =====================================================
   LOAD PERSEDIAAN
===================================================== */

async function loadPersediaan() {
    try {
        const [barangResult, bahanResult, layers] = await Promise.all([
            supabaseClient.from("barang_jadi")
                .select("*")
                .eq("aktif", true)
                .order("kode_barang", { ascending: true }),
            supabaseClient.from("bahan_baku")
                .select("*")
                .eq("aktif", true)
                .order("kode_bahan", { ascending: true }),
            fetchAllSupabaseRows(supabaseClient.from("lapisan_persediaan_fifo")
                .select("id_lapisan, tanggal, id_barang, id_bahan, jumlah_sisa, harga_perolehan_satuan")
                .gt("jumlah_sisa", 0)
                .order("tanggal", { ascending: true })
                .order("id_lapisan", { ascending: true }))
        ]);
        if (barangResult.error) throw barangResult.error;
        if (bahanResult.error) throw bahanResult.error;
        dataBarangJadi = barangResult.data || [];
        dataBahanBaku = bahanResult.data || [];
        dataFifoLayers = layers;
        renderPersediaan();
    } catch (error) {
        console.error("Gagal memuat laporan persediaan:", error);
        showNotification(error.message || "Gagal memuat laporan persediaan.", "error");
    }
}


/* =====================================================
   TAMPILKAN PERSEDIAAN
===================================================== */

function renderPersediaan(inventoryProducts = dataBarangJadi) {
    const tabel = document.getElementById("tabelPersediaan");
    if (!tabel) return;

    const layerValues = new Map();
    dataFifoLayers.forEach((layer) => {
        const key = layer.id_bahan !== null
            ? `bahan-${layer.id_bahan}`
            : `barang-${layer.id_barang}`;
        layerValues.set(
            key,
            (layerValues.get(key) || 0)
                + Number(layer.jumlah_sisa) * Number(layer.harga_perolehan_satuan)
        );
    });
    const finishedRows = inventoryProducts.map((item) => ({
        type: "Barang Jadi",
        code: item.kode_barang,
        name: item.nama_barang,
        category: `${item.kategori || "-"} / ${item.warna || "-"} / ${item.ukuran || "-"}`,
        stock: Number(item.stok || 0),
        unit: "pcs",
        unitCost: Number(item.stok) > 0
            ? (layerValues.get(`barang-${item.id_barang}`) || 0) / Number(item.stok)
            : 0,
        value: layerValues.get(`barang-${item.id_barang}`) || 0,
        salePrice: Number(item.harga_jual || 0)
    }));
    const materialRows = dataBahanBaku.map((item) => ({
        type: "Bahan Baku",
        code: item.kode_bahan,
        name: item.nama_bahan,
        category: item.jenis_bahan || "-",
        stock: Number(item.stok || 0),
        unit: item.satuan,
        unitCost: Number(item.stok) > 0
            ? (layerValues.get(`bahan-${item.id_bahan}`) || 0) / Number(item.stok)
            : 0,
        value: layerValues.get(`bahan-${item.id_bahan}`) || 0,
        salePrice: null
    }));
    const rows = materialRows.concat(finishedRows);
    const materialTotal = materialRows.reduce((sum, item) => sum + item.value, 0);
    const finishedTotal = finishedRows.reduce((sum, item) => sum + item.value, 0);
    document.getElementById("nilaiPersediaanBahanBaku").textContent = formatRupiah(materialTotal);
    document.getElementById("nilaiPersediaanBarangJadi").textContent = formatRupiah(finishedTotal);

    if (rows.length === 0) {
        tabel.innerHTML = `
            <tr>
                <td colspan="10" class="empty-data">
                    Belum ada data persediaan.
                </td>
            </tr>
        `;
        return;
    }

    tabel.innerHTML = rows.map((item, index) => {
        const stock = item.stock;
        const stockClass = stock === 0
            ? "stok-habis"
            : "stok-aman";

        return `
            <tr>
                <td>${index + 1}</td>
                <td>${escapeHTML(item.code)}</td>
                <td>${escapeHTML(item.type)}</td>
                <td>${escapeHTML(item.name)}</td>
                <td>${escapeHTML(item.category)}</td>
                <td class="${stockClass}">${formatDashboardQuantity(stock)}</td>
                <td>${escapeHTML(item.unit)}</td>
                <td>${formatRupiah(item.unitCost)}</td>
                <td>${formatRupiah(item.value)}</td>
                <td>${item.salePrice === null ? "-" : formatRupiah(item.salePrice)}</td>
            </tr>
        `;
    }).join("");
}


/* =====================================================
   SIMPAN TRANSAKSI
===================================================== */

async function saveTransaksi(event) {
    event.preventDefault();
    const tanggal = document.getElementById("tanggalTransaksi").value;
    const jenisTransaksi = document.getElementById("jenisTransaksi").value;
    const jumlah = Number(document.getElementById("jumlahTransaksi").value);
    const hargaPerolehan = Number(document.getElementById("hargaPerolehanTransaksi").value);
    const metodePembayaran = document.getElementById("metodePembayaranTransaksi").value;
    const itemValue = document.getElementById("itemTransaksi").value;
    const supplierId = document.getElementById("supplierTransaksi").value;
    const selectedItem = parseInventorySelection(itemValue);
    const itemType = selectedItem.type;
    const itemId = selectedItem.id;
    const isCustomerReturn = jenisTransaksi === "retur_pelanggan";
    const originalSaleId = Number(document.getElementById("transaksiAsalRetur").value);
    const originalSale = isCustomerReturn
        ? dataTransaksi.find((item) => Number(item.id_transaksi) === originalSaleId)
        : null;
    const returnCondition = document.getElementById("kondisiRetur").value;
    const customerName = document.getElementById("namaPelangganRetur").value.trim();
    const customerContact = document.getElementById("kontakPelangganRetur").value.trim();
    const productId = isCustomerReturn && originalSale
        ? Number(originalSale.id_barang)
        : itemId;
    const product = dataBarangJadi.find((item) => Number(item.id_barang) === productId);
    const material = dataBahanBaku.find((item) => Number(item.id_bahan) === itemId);
    const isPurchase = ["masuk_barang", "masuk_bahan"].includes(jenisTransaksi);
    const isFinishedGoodsPurchase = jenisTransaksi === "masuk_barang";
    const isMaterialPurchase = jenisTransaksi === "masuk_bahan";
    const isInternalConversion = isFinishedGoodsPurchase && supplierId === "INTERNAL";
    const isMaterialUsage = jenisTransaksi === "bahan_keluar";
    const isSale = jenisTransaksi === "keluar";
    const supportedTypes = [
        "masuk_barang", "masuk_bahan", "bahan_keluar",
        "keluar", "rusak", "retur_pelanggan"
    ];
    const selectedRecord = itemType === "bahan" ? material : product;

    if (!tanggal || !supportedTypes.includes(jenisTransaksi)
        || (!isCustomerReturn && (!selectedRecord
            || (isMaterialPurchase || isMaterialUsage) !== (itemType === "bahan")))
        || (jenisTransaksi === "rusak" && itemType !== "barang")
        || (isCustomerReturn && (!originalSale || originalSale.jenis_transaksi !== "KELUAR" || !product))) {
        showNotification("Pilih tanggal, jenis aktivitas, dan data yang valid.", "warning");
        return;
    }

    const fractionalQuantityAllowed = isMaterialPurchase || isMaterialUsage;
    const validQuantityPrecision = fractionalQuantityAllowed
        ? Math.round(jumlah * 100) === jumlah * 100
        : Number.isInteger(jumlah);
    if (!Number.isFinite(jumlah) || !validQuantityPrecision || jumlah <= 0) {
        showNotification(
            fractionalQuantityAllowed
                ? "Jumlah bahan baku harus positif dengan maksimal 2 angka desimal."
                : "Jumlah barang jadi harus berupa bilangan bulat positif.",
            "warning"
        );
        return;
    }

    if (isCustomerReturn) {
        const remaining = getRemainingReturnQuantity(originalSale);
        if (jumlah > remaining) {
            showNotification(`Jumlah retur melebihi sisa ${remaining} pcs dari penjualan asal.`, "warning");
            return;
        }
        if (!["LAYAK_JUAL", "CACAT"].includes(returnCondition)) {
            showNotification("Pilih kondisi barang yang dikembalikan pelanggan.", "warning");
            return;
        }
        if (!customerName) {
            showNotification("Isi nama pembeli untuk mencatat retur pelanggan.", "warning");
            return;
        }
        if (getSaleUnitPrice(originalSale) <= 0
            || Number(originalSale.nilai_persediaan || 0) <= 0) {
            showNotification("Penjualan asal belum memiliki harga jual dan HPP yang valid untuk retur.", "warning");
            return;
        }
    }

    if (isPurchase && !isInternalConversion
        && (!Number.isFinite(hargaPerolehan) || hargaPerolehan <= 0)) {
        showNotification("Harga perolehan masuk per satuan wajib lebih dari 0.", "warning");
        return;
    }

    if (isPurchase && !supplierId) {
        showNotification("Pilih supplier atau sumber barang masuk.", "warning");
        return;
    }
    if (isPurchase && !isInternalConversion
        && !dataSupplier.some((supplier) => String(supplier.id_supplier) === supplierId)) {
        showNotification("Pilih supplier aktif yang tersedia.", "warning");
        return;
    }

    let internalMaterials = [];
    let internalLaborCost = 0;
    let internalOverheadCost = 0;
    let grossMarginPercent = 45;
    if (isFinishedGoodsPurchase) {
        grossMarginPercent = Number(document.getElementById("targetGrossMargin").value);
        if (!Number.isFinite(grossMarginPercent)
            || grossMarginPercent < 0 || grossMarginPercent >= 100
            || Math.round(grossMarginPercent * 100) !== grossMarginPercent * 100) {
            showNotification("Target gross margin harus valid dan di bawah 100%.", "warning");
            return;
        }
    }
    if (isInternalConversion) {
        internalLaborCost = Number(document.getElementById("internalLaborCost").value);
        internalOverheadCost = Number(document.getElementById("internalOverheadCost").value);
        if (!Number.isInteger(internalLaborCost) || internalLaborCost < 0
            || !Number.isInteger(internalOverheadCost) || internalOverheadCost < 0) {
            showNotification("Biaya TKL dan BOP harus berupa angka rupiah utuh nol atau lebih.", "warning");
            return;
        }
        const rows = getInternalMaterialUsageRows();
        const usedMaterialIds = new Set();
        for (const row of rows) {
            const materialId = Number(row.id);
            const quantity = Number(row.quantity);
            if (!materialId && !quantity) continue;
            if (!Number.isInteger(materialId)
                || !dataBahanBaku.some((item) => Number(item.id_bahan) === materialId)
                || !Number.isFinite(quantity)
                || quantity <= 0
                || Math.round(quantity * 100) !== quantity * 100) {
                showNotification("Pilih bahan dan masukkan jumlah pemakaian positif dengan maksimal 2 angka desimal.", "warning");
                return;
            }
            if (usedMaterialIds.has(materialId)) {
                showNotification("Setiap bahan cukup ditambahkan satu kali; gabungkan jumlah pemakaiannya.", "warning");
                return;
            }
            usedMaterialIds.add(materialId);
            internalMaterials.push({ id_bahan: materialId, jumlah_per_pcs: quantity });
        }
        if (!internalMaterials.length) {
            showNotification("Pilih minimal satu bahan yang dipakai untuk membuat barang jadi.", "warning");
            return;
        }
        const preview = calculateInternalHppPreview();
        if (preview.error) {
            showNotification(preview.error, "warning");
            return;
        }
    }

    const hargaJual = isSale ? Number(product.harga_jual) : null;
    if (isSale && (!Number.isFinite(hargaJual) || hargaJual <= 0)) {
        showNotification("Atur harga jual tetap pada menu Barang Jadi sebelum mencatat penjualan.", "warning");
        return;
    }

    if ((isPurchase && !isInternalConversion || isSale || isCustomerReturn) && !metodePembayaran) {
        showNotification(isCustomerReturn ? "Pilih metode refund kepada pelanggan." : "Pilih metode pembayaran.", "warning");
        return;
    }

    const description = getAutoTransactionDescription();

    const payload = {
        tanggal: tanggal,
        jenis_transaksi: isFinishedGoodsPurchase
            ? "MASUK_BARANG"
            : (isMaterialPurchase ? "MASUK" : jenisTransaksi.toUpperCase()),
        keterangan: description || null,
        jumlah: jumlah,
        id_barang: product && !isMaterialPurchase && !isMaterialUsage ? product.id_barang : null,
        id_bahan: isMaterialPurchase || isMaterialUsage ? material.id_bahan : null,
        id_transaksi_asal: isCustomerReturn ? originalSale.id_transaksi : null,
        kondisi_retur: isCustomerReturn ? returnCondition : null,
        nama_pelanggan: isCustomerReturn ? customerName : null,
        kontak_pelanggan: isCustomerReturn ? customerContact || null : null,
        id_supplier: isPurchase && !isInternalConversion ? Number(supplierId) : null,
        harga_perolehan_satuan: isPurchase
            && !isInternalConversion
            ? hargaPerolehan
            : null,
        target_gross_margin_percent: isFinishedGoodsPurchase ? grossMarginPercent : null,
        harga_jual_satuan: isSale ? hargaJual : null,
        metode_pembayaran: (isPurchase && !isInternalConversion || isSale || isCustomerReturn)
            ? metodePembayaran
            : null
    };

    try {
        let successMessage;
        if (isInternalConversion) {
            const { data, error } = await supabaseClient.rpc("catat_konversi_stok_internal", {
                p_tanggal: tanggal,
                p_id_barang: productId,
                p_jumlah_output: jumlah,
                p_bahan: internalMaterials,
                p_tkl_per_pcs: internalLaborCost,
                p_bop_per_pcs: internalOverheadCost,
                p_target_gross_margin_percent: grossMarginPercent
            });
            if (error) throw error;
            const result = Array.isArray(data) ? data[0] : data;
            if (!result) throw new Error("Hasil perhitungan HPP internal tidak diterima dari database.");
            successMessage = `Barang jadi masuk. HPP FIFO termasuk bahan, TKL, dan BOP ${formatRupiah(result.hpp_per_pcs)}/pcs; harga jual SKU ${formatRupiah(result.harga_jual)} (gross margin ${result.target_gross_margin_percent}%).`;
        } else {
            const { error } = await supabaseClient
                .from("transaksi")
                .insert([payload]);
            if (error) throw error;
            successMessage = ({
                masuk_barang: "Stok masuk tercatat; HPP dan harga jual SKU diperbarui otomatis.",
                masuk_bahan: "Pembelian bahan baku tercatat; layer FIFO baru berhasil dibuat.",
                bahan_keluar: "Pemakaian bahan baku tercatat; biaya aktual dihitung dengan FIFO.",
                keluar: "Penjualan tercatat; HPP dihitung dari lapisan FIFO dan laba kotor diperbarui.",
                retur_pelanggan: returnCondition === "LAYAK_JUAL"
                    ? "Retur pelanggan tercatat; refund dan stok layak jual diperbarui."
                    : "Retur pelanggan cacat tercatat; refund dicatat tanpa menambah stok jual.",
                rusak: "Barang rusak/cacat tercatat; stok dan beban kerusakan diperbarui."
            })[jenisTransaksi];
        }

        showNotification(successMessage, "success");

        const form = document.getElementById("transaksiForm");
        form.reset();
        form.dataset.dirty = "false";
        renderInternalMaterialUsageRows([]);
        document.getElementById("tanggalTransaksi").value = getTodayDateString();
        document.getElementById("jenisTransaksi").value = jenisTransaksi;
        syncTransactionForm();
        document.getElementById("nilaiTransaksiPreview").textContent = "";

        await Promise.all([
            loadTransaksi(),
            loadBarangJadi(),
            loadBahanBaku(),
            loadPersediaan(),
            loadDashboard()
        ]);
        populateStockOpnameOptions();
        populateInventoryCardOptions();
        if (document.getElementById("laporan").classList.contains("active-page")) await loadAccountingReport();
        if (document.getElementById("kartu-persediaan").classList.contains("active-page")) await loadInventoryCard();
    } catch (error) {
        console.error(error);
        const message = [error.message, error.details, error.hint].filter(Boolean).join(" ");
        showNotification(message || "Gagal menyimpan transaksi barang.", "error");
    }
}



/* =====================================================
   AUTO REFRESH OTOMATIS (POLLING)
   =====================================================
   Fungsi ini otomatis memuat ulang data dari Supabase
   setiap 5 detik, tanpa user perlu klik tombol Refresh.

   Yang di-refresh hanya halaman yang sedang aktif,
   jadi tidak boros request ke Supabase.
===================================================== */

let autoRefreshTimer = null;

async function autoRefreshActivePage() {

    if (!activeUserId) {
        return;
    }

    // Jangan refresh kalau tab browser tidak aktif
    // (hemat kuota & resource)
    if (document.hidden) {
        return;
    }


    // Jangan refresh kalau user sedang mengisi form
    // (biar input yang sedang diketik tidak hilang)
    const formBarangJadi = document.getElementById("formBarangJadi");
    const transaksiForm = document.getElementById("transaksiForm");

    const sedangIsiForm =
        (formBarangJadi && !formBarangJadi.classList.contains("hidden")) ||
        (transaksiForm && transaksiForm.dataset.dirty === "true");

    if (sedangIsiForm) {
        return;
    }


    // Cari halaman yang sedang aktif
    const halamanAktif = document.querySelector(".page.active-page");

    if (!halamanAktif) {
        return;
    }


    try {

        // Refresh sesuai halaman yang sedang dibuka
        switch (halamanAktif.id) {

            case "dashboard":
                await loadDashboard();
                break;

            case "barang-jadi":
                await loadBarangJadi();
                break;

            case "bahan-baku":
                await loadBahanBaku();
                break;

            case "supplier":
                await loadSuppliers();
                break;

            case "stock-opname":
                await loadStockOpnames();
                await loadBarangJadi();
                await loadBahanBaku();
                populateStockOpnameOptions();
                break;

            case "kartu-persediaan":
                if (document.getElementById("kartuPersediaanBarang").value) {
                    await loadInventoryCard();
                }
                break;

            case "transaksi":
                await loadBarangJadi();
                await loadBahanBaku();
                await loadTransaksi();
                break;

            case "persediaan":
                await loadPersediaan();
                break;

            case "laporan":
                await loadAccountingReport();
                break;

            default:
                break;
        }

    } catch (error) {

        // Kalau gagal refresh, jangan spam notifikasi.
        // Cukup tampilkan di console saja.
        console.warn("Auto refresh gagal:", error);

    }

}


/* =====================================================
   JALANKAN AUTO REFRESH
   =====================================================
   Setiap 5 detik (5000 ms).
   Kalau mau lebih cepat/g lambat, ubah angka 5000:
   - 3000  = 3 detik  (lebih sering, agak boros)
   - 5000  = 5 detik  (rekomendasi)
   - 10000 = 10 detik (lebih hemat)
===================================================== */

document.addEventListener("DOMContentLoaded", function () {

    // Bersihkan timer kalau ada (hindari duplikat)
    if (autoRefreshTimer) {
        clearInterval(autoRefreshTimer);
    }

    autoRefreshTimer = setInterval(
        autoRefreshActivePage,
        5000
    );

    console.log("✅ Auto refresh aktif (tiap 5 detik)");

});