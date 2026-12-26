
'use client';
import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Cash = {
  id: string;
  occurred_at: string;
  description: string;
  direction: "in" | "out" | "transfer";
  amount: number;
  category?: string | null;
  contributor?: string | null;
};

type DashboardProps = {
  email: string;
  displayName: string;
  cash: Cash[];
  orders: any[];
  ads: any[];
  products: any[];
  audit: any[];
  members: any[];
};

type Tab =
  | "overview"
  | "cash"
  | "ads"
  | "orders"
  | "inventory"
  | "audit";

const menu: { id: Tab; label: string; icon: string }[] = [
  { id: "overview", label: "Tổng quan", icon: "▦" },
  { id: "cash", label: "Dòng tiền", icon: "↔" },
  { id: "ads", label: "Quảng cáo", icon: "◈" },
  { id: "orders", label: "Đơn hàng", icon: "▤" },
  { id: "inventory", label: "Kho hàng", icon: "▣" },
  { id: "audit", label: "Nhật ký", icon: "◷" },
];

function getTodayVN() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export default function Dashboard({
  email,
  displayName,
  cash,
  orders,
  ads,
  products,
  audit,
  members,
}: DashboardProps) {
  const [tab, setTab] = useState<Tab>("overview");
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function refreshData() {
    startTransition(() => {
      router.refresh();
    });
  }

  function changeTab(nextTab: Tab) {
    startTransition(() => {
      setTab(nextTab);
    });
  }
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [success, setSuccess] = useState("");
  function notify(message: string) {
    setSuccess(message);
    setErr("");
}

  const money = (n: number) =>
    new Intl.NumberFormat("vi-VN").format(Number(n) || 0) + "đ";

  const revenue = orders
    .filter((x) => x.status === "delivered")
    .reduce((s, x) => s + Number(x.total_amount || 0), 0);

  const spend = ads
    .filter((x) => x.kind === "spend")
    .reduce((s, x) => s + Number(x.amount || 0), 0);

  const topup = ads
    .filter((x) => x.kind === "topup")
    .reduce((s, x) => s + Number(x.amount || 0), 0);

  const income = cash
    .filter((x) => x.direction === "in")
    .reduce((s, x) => s + Number(x.amount || 0), 0);

  const expense = cash
    .filter((x) => x.direction === "out")
    .reduce((s, x) => s + Number(x.amount || 0), 0);

  // Chỉ tính tiền thực vào và thực ra khỏi quỹ.
  // Chuyển nội bộ không làm thay đổi tổng số dư quỹ.
  const walletBalance = income - expense;

  const walletTopups = cash
    .filter(
      (x) =>
        x.direction === "in" &&
        x.category === "wallet_topup"
    );

  const totalWalletTopups = walletTopups.reduce(
    (s, x) => s + Number(x.amount || 0),
    0
  );

  const cuongTopup = walletTopups
    .filter((x) => x.contributor === "admincuong")
    .reduce((s, x) => s + Number(x.amount || 0), 0);

  const huyTopup = walletTopups
    .filter((x) => x.contributor === "lvhlehuy2709")
    .reduce((s, x) => s + Number(x.amount || 0), 0);

  const lowStock = products.filter(
    (x) => Number(x.on_hand || 0) <= Number(x.min_stock || 0)
  );

  async function getShop() {
    const supabase = createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      throw new Error("Phiên đăng nhập đã hết hạn.");
    }

    const { data: member, error } = await supabase
      .from("shop_members")
      .select("shop_id")
      .eq("user_id", user.id)
      .single();

    if (error || !member) {
      throw new Error("Không tìm thấy cửa hàng của tài khoản.");
    }

    return { supabase, user, shopId: member.shop_id };
  }

  async function submit(
    e: FormEvent<HTMLFormElement>,
    action: (fd: FormData) => Promise<void>
  ) {
    e.preventDefault();

    const form = e.currentTarget;
    setBusy(true);
    setErr("");
    setSuccess("");

    try {
      const fd = new FormData(form);
      await action(fd);
      refreshData();
    } catch (error: any) {
      setErr(error.message || "Có lỗi xảy ra.");
    } finally {
      setBusy(false);
    }
  }

  // THÊM GIAO DỊCH DÒNG TIỀN
  async function addCash(e: FormEvent<HTMLFormElement>) {
    await submit(e, async (fd) => {
      const { supabase, user, shopId } = await getShop();

      const direction = String(fd.get("direction"));
      const contributor = String(fd.get("contributor") || "");
      const amount = Number(fd.get("amount"));

      if (!["in", "out", "transfer"].includes(direction)) {
        throw new Error("Loại giao dịch không hợp lệ.");
      }

      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error("Số tiền phải lớn hơn 0.");
      }

      const category =
        direction === "in"
          ? "wallet_topup"
          : direction === "out"
            ? "operating_expense"
            : "internal_transfer";

      const { error } = await supabase
        .from("cash_transactions")
        .insert({
          shop_id: shopId,
          occurred_at: String(fd.get("date")),
          description: String(fd.get("description")),
          direction,
          category,
          contributor,
          amount,
          created_by: user.id,
        });

      if (error) throw error;
    });
  }

  // THÊM GIAO DỊCH ADS
  async function addAds(e: FormEvent<HTMLFormElement>) {
    await submit(e, async (fd) => {
      const { supabase } = await getShop();

      const amount = Number(fd.get("amount"));

      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error("Số tiền chi Ads phải lớn hơn 0.");
      }

      const { error } = await supabase.rpc("record_ad_spend", {
        p_occurred_at: String(fd.get("date")),
        p_amount: amount,
        p_contributor: String(fd.get("contributor") || ""),
        p_note: String(fd.get("note") || ""),
      });

      if (error) throw error;
    });
  }

  // THÊM SẢN PHẨM
  async function addProduct(e: FormEvent<HTMLFormElement>) {
    await submit(e, async (fd) => {
      const { supabase, user, shopId } = await getShop();

      const sku = String(fd.get("sku")).trim().toUpperCase();
      const name = String(fd.get("name")).trim();
      const unit = String(fd.get("unit")).trim();
      const costPrice = Number(fd.get("cost_price"));
      const quantity = Number(fd.get("on_hand"));
      const minStock = Number(fd.get("min_stock"));
      const notes = String(fd.get("notes") || "");

      if (!sku || !name || !unit) {
        throw new Error("Vui lòng nhập đầy đủ thông tin sản phẩm.");
      }

      if (
        !Number.isFinite(quantity) ||
        quantity < 0 ||
        !Number.isFinite(costPrice) ||
        costPrice < 0
      ) {
        throw new Error("Số lượng và giá nhập không hợp lệ.");
      }

      if (!Number.isFinite(minStock) || minStock < 0) {
        throw new Error("Mức tồn kho tối thiểu không hợp lệ.");
      }

      // Kiểm tra SKU đã tồn tại trong shop chưa
      const { data: existing, error: findError } = await supabase
        .from("products")
        .select("id, on_hand")
        .eq("shop_id", shopId)
        .eq("sku", sku)
        .maybeSingle();

      if (findError) throw findError;

      if (existing) {
        // SKU đã có: cộng số lượng nhập thêm
        const newStock = Number(existing.on_hand || 0) + quantity;

        const { error } = await supabase
          .from("products")
          .update({
            name,
            unit,
            cost_price: costPrice,
            min_stock: minStock,
            on_hand: newStock,
            notes,
          })
          .eq("id", existing.id)
          .eq("shop_id", shopId);

        if (error) throw error;

        notify(
          `Đã nhập thêm ${quantity} ${unit}. Tồn kho mới: ${newStock} ${unit}.`
        );
      } else {
        // SKU chưa có: tạo sản phẩm mới
        const { error } = await supabase
          .from("products")
          .insert({
            shop_id: shopId,
            sku,
            name,
            unit,
            cost_price: costPrice,
            min_stock: minStock,
            on_hand: quantity,
            notes,
            created_by: user.id,
          });

        if (error) throw error;

        notify("Đã tạo sản phẩm mới thành công.");
      }
    });
  }

  // THÊM ĐƠN HÀNG
  async function addOrder(e: FormEvent<HTMLFormElement>) {
    await submit(e, async (fd) => {
      const { supabase, user, shopId } = await getShop();

      const { error } = await supabase.from("orders").insert({
        shop_id: shopId,
        order_code: String(fd.get("order_code")),
        status: "pending",
        total_amount: Number(fd.get("total_amount")),
        created_by: user.id,
      });

      if (error) throw error;
    });
  }

  // CẬP NHẬT TRẠNG THÁI ĐƠN
  async function updateOrder(id: string, status: string) {
    setBusy(true);
    setErr("");

    try {
      const { supabase } = await getShop();

      const { error } = await supabase
        .from("orders")
        .update({ status })
        .eq("id", id);

      if (error) throw error;

      refreshData();
    } catch (error: any) {
      setErr(error.message || "Không thể cập nhật đơn hàng.");
    } finally {
      setBusy(false);
    }
  }

  // XÓA SẢN PHẨM
  async function deleteProduct(id: string) {
    if (!window.confirm("Bạn có chắc muốn xóa sản phẩm này?")) return;

    setBusy(true);
    setErr("");

    try {
      const { supabase } = await getShop();

      const { error } = await supabase
        .from("products")
        .delete()
        .eq("id", id);

      if (error) throw error;

      refreshData();
    } catch (error: any) {
      setErr(error.message || "Không thể xóa sản phẩm.");
    } finally {
      setBusy(false);
    }
  }

  const title = menu.find((x) => x.id === tab)?.label || "Tổng quan";

  function Panel({ children }: { children: React.ReactNode }) {
    return <div className="panel">{children}</div>;
  }

  function DirectionLabel({ value }: { value: string }) {
    if (value === "in") return <>Thu tiền</>;
    if (value === "out") return <>Chi tiền</>;
    return <>Chuyển khoản</>;
  }

  return (
    <main className="shell">
      {(busy || isPending) && (
        <div className="loading-overlay">
          <div className="loading-box">
            <div className="loading-spinner" />
            <strong>
              {busy ? "Đang xử lý dữ liệu..." : "Đang tải dữ liệu..."}
            </strong>
            <span>Shop HC Online</span>
          </div>
        </div>
      )}
      <header className="top">
        <div>
          <div className="muted">
            SHOP FACEBOOK · QUẢN LÝ KINH DOANH
          </div>
          <div className="brand">SHOP HC ONLINE</div>
        </div>

        <div>
          <strong>{displayName}</strong>
          <div className="muted">{email}</div>

          <form action="/logout" method="post">
            <button className="btn secondary" style={{ marginTop: 6 }}>
              Đăng xuất
            </button>
          </form>
        </div>
      </header>

      <div className="layout">
        <nav className="nav">
          {menu.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                changeTab(item.id);
                setErr("");
                setSuccess("");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="nav-link"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                width: "100%",
                padding: "13px 16px",
                border: 0,
                borderRadius: 9,
                cursor: "pointer",
                textAlign: "left",
                fontSize: 15,
                background: tab === item.id ? "#e8efff" : "transparent",
                color: tab === item.id ? "#315efb" : "inherit",
                fontWeight: tab === item.id ? 700 : 500,
              }}
            >
              <span>{item.icon}</span>
              {item.label}
            </button>
          ))}
        </nav>

        <section>
          <div style={{ marginBottom: 20 }}>
            <h1>{title}</h1>
            <p className="muted">SHOP HC ONLINE · Quản lý kinh doanh</p>
          </div>

          {err && <div className="alert error">{err}</div>}
          {success && <div className="alert">{success}</div>}

          {/* TỔNG QUAN */}
          {tab === "overview" && (
            <>
              <div className="cards">
                <div className="metric">
                  <small>Doanh thu đơn đã giao</small>
                  <strong>{money(revenue)}</strong>
                </div>
                <div className="metric">
                  <small>Đã nạp ví Ads</small>
                  <strong>{money(topup)}</strong>
                </div>
                <div className="metric">
                  <small>Chi phí Ads</small>
                  <strong>{money(spend)}</strong>
                </div>
                <div className="metric">
                  <small>Số mã hàng</small>
                  <strong>{products.length}</strong>
                </div>
                <div className="metric">
                  <small>Tổng đơn hàng</small>
                  <strong>{orders.length}</strong>
                </div>
                <div className="metric">
                  <small>Hàng cần nhập thêm</small>
                  <strong>{lowStock.length}</strong>
                </div>
                <div className="metric">
                  <small>Tổng thu tiền</small>
                  <strong>{money(income)}</strong>
                </div>
                <div className="metric">
                  <small>Tổng chi tiền</small>
                  <strong>{money(expense)}</strong>
                </div>
              </div>

              <Panel>
                <h2>Tổng kết kinh doanh</h2>
                <div className="row">
                  <div className="metric">
                    <small>Doanh thu đơn đã giao</small>
                    <strong>{money(revenue)}</strong>
                  </div>
                  <div className="metric">
                    <small>Chênh lệch thu chi</small>
                    <strong>{money(income - expense)}</strong>
                  </div>
                </div>
                <p className="muted">
                  Đây là số liệu tổng hợp từ dữ liệu hiện có.
                  Chưa trừ giá vốn hàng bán.
                </p>
              </Panel>

              <Panel>
                <h2>Giao dịch dòng tiền gần đây</h2>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Ngày</th>
                      <th>Nội dung</th>
                      <th>Loại</th>
                      <th>Người thực hiện</th>
                      <th>Số tiền</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cash.slice(0, 8).map((x) => (
                      <tr key={x.id}>
                        <td>{x.occurred_at}</td>
                        <td>{x.description}</td>
                        <td><DirectionLabel value={x.direction} /></td>
                        <td>{x.contributor || "Chưa xác định"}</td>
                        <td>{money(x.amount)}</td>
                      </tr>
                    ))}
                    {!cash.length && (
                      <tr><td colSpan={5}>Chưa có giao dịch</td></tr>
                    )}
                  </tbody>
                </table>
              </Panel>
            </>
          )}

          {/* DÒNG TIỀN */}
          {tab === "cash" && (
            <Panel>
              <h2>Quản lý dòng tiền Shop HC</h2>

              <div className="cards">
                <div className="metric">
                  <small>Tổng tiền nạp vào quỹ</small>
                  <strong>{money(totalWalletTopups)}</strong>
                </div>

                <div className="metric">
                  <small>Cường đã nạp</small>
                  <strong>{money(cuongTopup)}</strong>
                </div>

                <div className="metric">
                  <small>Huy đã nạp</small>
                  <strong>{money(huyTopup)}</strong>
                </div>

                <div className="metric">
                  <small>Tổng tiền vào</small>
                  <strong>{money(income)}</strong>
                </div>

                <div className="metric">
                  <small>Tổng tiền chi</small>
                  <strong>{money(expense)}</strong>
                </div>

                <div className="metric">
                  <small>Số dư quỹ chung</small>
                  <strong>{money(walletBalance)}</strong>
                </div>
              </div>

              <h3>Ghi nhận giao dịch quỹ</h3>

              <form onSubmit={addCash}>
                <div className="row">
                  <div className="field">
                    <label>Ngày giao dịch</label>
                    <input
                      type="date"
                      name="date"
                      required
                      defaultValue={getTodayVN()}
                    />
                  </div>

                  <div className="field">
                    <label>Loại giao dịch</label>
                    <select name="direction" required defaultValue="in">
                      <option value="in">Nạp ví - Bổ sung quỹ</option>
                      <option value="out">Chi tiền từ quỹ</option>
                      <option value="transfer">Chuyển quỹ nội bộ</option>
                    </select>
                  </div>
                </div>

                <div className="field">
                  <label>Người nạp / Người thực hiện</label>
                  <select name="contributor" required defaultValue="">
                    <option value="" disabled>Chọn người thực hiện</option>
                    <option value="admincuong">admincuong</option>
                    <option value="lvhlehuy2709">lvhlehuy2709</option>
                  </select>
                </div>

                <div className="field">
                  <label>Số tiền (đ)</label>
                  <input
                    name="amount"
                    type="number"
                    min="1"
                    step="1"
                    required
                    placeholder="Ví dụ: 5000000"
                  />
                </div>

                <div className="field">
                  <label>Nội dung giao dịch</label>
                  <input
                    name="description"
                    required
                    placeholder="Ví dụ: Cường nạp tiền nhập lô hàng tháng 12"
                  />
                </div>

                <button className="btn" disabled={busy}>
                  {busy ? "Đang lưu..." : "Lưu giao dịch"}
                </button>
              </form>

              <h3>Lịch sử nạp quỹ</h3>

              <table className="table">
                <thead>
                  <tr>
                    <th>Ngày</th>
                    <th>Người nạp</th>
                    <th>Nội dung</th>
                    <th>Số tiền</th>
                  </tr>
                </thead>
                <tbody>
                  {walletTopups.map((x) => (
                    <tr key={x.id}>
                      <td>{x.occurred_at}</td>
                      <td>{x.contributor || "-"}</td>
                      <td>{x.description}</td>
                      <td>{money(x.amount)}</td>
                    </tr>
                  ))}

                  {!walletTopups.length && (
                    <tr>
                      <td colSpan={4}>Chưa có khoản nạp quỹ nào.</td>
                    </tr>
                  )}
                </tbody>
              </table>

              <h3>Sổ giao dịch quỹ</h3>

              <table className="table">
                <thead>
                  <tr>
                    <th>Ngày</th>
                    <th>Nội dung</th>
                    <th>Người thực hiện</th>
                    <th>Loại</th>
                    <th>Số tiền</th>
                  </tr>
                </thead>
                <tbody>
                  {cash.map((x) => (
                    <tr key={x.id}>
                      <td>{x.occurred_at}</td>
                      <td>{x.description}</td>
                      <td>{x.contributor || "-"}</td>
                      <td>
                        {x.direction === "in"
                          ? "Nạp tiền vào quỹ"
                          : x.direction === "out"
                            ? "Chi tiền từ quỹ"
                            : "Chuyển nội bộ"}
                      </td>
                      <td>{money(x.amount)}</td>
                    </tr>
                  ))}

                  {!cash.length && (
                    <tr>
                      <td colSpan={5}>Chưa có giao dịch.</td>
                    </tr>
                  )}
                </tbody>
              </table>

              <p className="muted">
                Nạp quỹ là khoản tiền cá nhân bổ sung vào quỹ chung, không phải
                doanh thu bán hàng. Chuyển nội bộ không làm thay đổi số dư quỹ.
              </p>
            </Panel>
          )}

          {/* QUẢNG CÁO */}
          {tab === "ads" && (
            <Panel>
              <h2>Quản lý quảng cáo Facebook</h2>

              <div className="cards">
                <div className="metric">
                  <small>Tổng tiền nạp</small>
                  <strong>{money(topup)}</strong>
                </div>
                <div className="metric">
                  <small>Facebook đã tiêu</small>
                  <strong>{money(spend)}</strong>
                </div>
                <div className="metric">
                  <small>Chênh lệch nạp - tiêu</small>
                  <strong>{money(topup - spend)}</strong>
                </div>
              </div>

              <h3>Thêm giao dịch quảng cáo</h3>

              <form onSubmit={addAds}>
                <div className="row">
                  <div className="field">
                    <label>Ngày</label>
                    <input
                      name="date"
                      type="date"
                      required
                      defaultValue={getTodayVN()}
                    />
                  </div>

                  <div className="field">
                    <label>Hình thức chi</label>
                    <input value="Chi quảng cáo từ quỹ Shop HC" readOnly />
                  </div>
                </div>

                <div className="field">
                  <label>Số tiền</label>
                  <input name="amount" type="number" min="1" required />
                </div>

                <div className="field">
                  <label>Người phụ trách</label>
                  <input name="contributor" />
                </div>

                <div className="field">
                  <label>Ghi chú</label>
                  <input name="note" />
                </div>

                <button className="btn" disabled={busy}>
                  {busy ? "Đang lưu..." : "Lưu giao dịch Ads"}
                </button>
              </form>

              <h3>Giao dịch Ads</h3>

              <table className="table">
                <thead>
                  <tr>
                    <th>Ngày</th>
                    <th>Loại</th>
                    <th>Số tiền</th>
                    <th>Người phụ trách</th>
                    <th>Ghi chú</th>
                  </tr>
                </thead>
                <tbody>
                  {ads.map((x) => (
                    <tr key={x.id}>
                      <td>{x.occurred_at}</td>
                      <td>{x.kind === "topup" ? "Nạp ví" : "Chi Ads"}</td>
                      <td>{money(x.amount)}</td>
                      <td>{x.contributor || "-"}</td>
                      <td>{x.note || "-"}</td>
                    </tr>
                  ))}
                  {!ads.length && (
                    <tr><td colSpan={5}>Chưa có giao dịch Ads</td></tr>
                  )}
                </tbody>
              </table>
            </Panel>
          )}

          {/* ĐƠN HÀNG */}
          {tab === "orders" && (
            <Panel>
              <h2>Quản lý đơn hàng</h2>

              <h3>Thêm đơn hàng</h3>

              <form onSubmit={addOrder}>
                <div className="field">
                  <label>Mã đơn hàng</label>
                  <input
                    name="order_code"
                    required
                    placeholder="VD: DH001"
                  />
                </div>

                <div className="field">
                  <label>Tổng tiền đơn hàng (đ)</label>
                  <input
                    name="total_amount"
                    type="number"
                    min="0"
                    required
                  />
                </div>

                <button className="btn" disabled={busy}>
                  {busy ? "Đang lưu..." : "Tạo đơn hàng"}
                </button>
              </form>

              <h3>Danh sách đơn hàng</h3>

              <table className="table">
                <thead>
                  <tr>
                    <th>Mã đơn</th>
                    <th>Tổng tiền</th>
                    <th>Trạng thái</th>
                    <th>Cập nhật trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((x) => (
                    <tr key={x.id}>
                      <td>{x.order_code || x.id.slice(0, 8)}</td>
                      <td>{money(x.total_amount)}</td>
                      <td>{x.status}</td>
                      <td>
                        <select
                          value={x.status}
                          disabled={busy}
                          onChange={(e) =>
                            updateOrder(x.id, e.target.value)
                          }
                        >
                          <option value="pending">Chờ xử lý</option>
                          <option value="confirmed">Đã xác nhận</option>
                          <option value="shipping">Đang giao</option>
                          <option value="delivered">Đã giao</option>
                          <option value="cancelled">Đã hủy</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                  {!orders.length && (
                    <tr><td colSpan={4}>Chưa có đơn hàng</td></tr>
                  )}
                </tbody>
              </table>
            </Panel>
          )}

          {/* KHO HÀNG */}
          {tab === "inventory" && (
            <Panel>
              <h2>Quản lý kho hàng</h2>

              <div className="cards">
                <div className="metric">
                  <small>Tổng mã hàng</small>
                  <strong>{products.length}</strong>
                </div>
                <div className="metric">
                  <small>Hàng cần nhập thêm</small>
                  <strong>{lowStock.length}</strong>
                </div>
              </div>

              <h3>Thêm sản phẩm</h3>

              <form onSubmit={addProduct}>
                <div className="row">
                  <div className="field">
                    <label>Mã SKU</label>
                    <input name="sku" required />
                  </div>
                  <div className="field">
                    <label>Tên sản phẩm</label>
                    <input name="name" required />
                  </div>
                </div>

                <div className="row">
                  <div className="field">
                    <label>Đơn vị</label>
                    <input name="unit" required placeholder="Cái, hộp..." />
                  </div>
                  <div className="field">
                    <label>Giá nhập</label>
                    <input
                      name="cost_price"
                      type="number"
                      min="0"
                      required
                    />
                  </div>
                </div>

                <div className="row">
                  <div className="field">
                    <label>Số lượng nhập thêm</label>
                    <input
                      name="on_hand"
                      type="number"
                      min="0"
                      required
                      defaultValue="0"
                      placeholder="Nhập số lượng hàng vừa nhập"
                    />
                  </div>
                  <div className="field">
                    <label>Mức tồn kho tối thiểu</label>
                    <input
                      name="min_stock"
                      type="number"
                      min="0"
                      required
                      defaultValue="5"
                    />
                  </div>
                </div>

                <div className="field">
                  <label>Ghi chú</label>
                  <input name="notes" />
                </div>

                <button className="btn" disabled={busy}>
                  {busy ? "Đang lưu..." : "Thêm sản phẩm"}
                </button>
              </form>

              <h3>Danh sách sản phẩm</h3>

              <table className="table">
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>Tên hàng</th>
                    <th>Đơn vị</th>
                    <th>Giá nhập</th>
                    <th>Tồn kho</th>
                    <th>Trạng thái</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((x) => (
                    <tr key={x.id}>
                      <td>{x.sku}</td>
                      <td>{x.name}</td>
                      <td>{x.unit}</td>
                      <td>{money(x.cost_price)}</td>
                      <td>{x.on_hand}</td>
                      <td>
                        <strong>
                          {Number(x.on_hand || 0)} {x.unit}
                        </strong>
                        <div className="muted">
                          {Number(x.on_hand || 0) <= Number(x.min_stock || 0)
                            ? "Sắp hết hàng"
                            : "Còn hàng"}
                        </div>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn secondary"
                          disabled={busy}
                          onClick={() => deleteProduct(x.id)}
                        >
                          Xóa
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!products.length && (
                    <tr><td colSpan={7}>Chưa có sản phẩm</td></tr>
                  )}
                </tbody>
              </table>
            </Panel>
          )}

          {/* NHẬT KÝ */}
          {tab === "audit" && (
            <Panel>
              <h2>Nhật ký hoạt động</h2>

              <table className="table">
                <thead>
                  <tr>
                    <th>Thời gian</th>
                    <th>Người thực hiện</th>
                    <th>Thao tác</th>
                    <th>Bảng</th>
                    <th>Mã bản ghi</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.map((x) => (
                    <tr key={x.id}>
                      <td>
                        {new Date(x.occurred_at).toLocaleString("vi-VN", {
                          timeZone: "Asia/Ho_Chi_Minh",
                          hour12: false,
                        })}
                      </td>
                      <td>
                        {members.find((m) => m.user_id === x.actor_id)
                          ?.display_name || x.actor_id || "Hệ thống"}
                      </td>
                      <td>{x.action}</td>
                      <td>{x.table_name}</td>
                      <td>{String(x.record_id).slice(0, 12)}</td>
                    </tr>
                  ))}
                  {!audit.length && (
                    <tr><td colSpan={5}>Chưa có hoạt động</td></tr>
                  )}
                </tbody>
              </table>
            </Panel>
          )}
        </section>
      </div>
    </main>
  );
}
