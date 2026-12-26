
'use client';

import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";

type Cash = {
  id: string;
  occurred_at: string;
  description: string;
  direction: string;
  amount: number;
  contributor: string | null;
  created_by: string;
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
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [success, setSuccess] = useState("");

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
      window.location.reload();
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

      const { error } = await supabase
        .from("cash_transactions")
        .insert({
          shop_id: shopId,
          occurred_at: String(fd.get("date")),
          description: String(fd.get("description")),
          direction: String(fd.get("direction")),
          amount: Number(fd.get("amount")),
          contributor: String(fd.get("contributor")),
          created_by: user.id,
        });

      if (error) throw error;
    });
  }

  // THÊM GIAO DỊCH ADS
  async function addAds(e: FormEvent<HTMLFormElement>) {
    await submit(e, async (fd) => {
      const { supabase, shopId } = await getShop();

      const { error } = await supabase
        .from("ad_transactions")
        .insert({
          shop_id: shopId,
          occurred_at: String(fd.get("date")),
          kind: String(fd.get("kind")),
          amount: Number(fd.get("amount")),
          contributor: String(fd.get("contributor") || ""),
          note: String(fd.get("note") || ""),
        });

      if (error) throw error;
    });
  }

  // THÊM SẢN PHẨM
  async function addProduct(e: FormEvent<HTMLFormElement>) {
    await submit(e, async (fd) => {
      const { supabase, user, shopId } = await getShop();

      const { error } = await supabase.from("products").insert({
        shop_id: shopId,
        sku: String(fd.get("sku")),
        name: String(fd.get("name")),
        unit: String(fd.get("unit")),
        cost_price: Number(fd.get("cost_price")),
        min_stock: Number(fd.get("min_stock")),
        on_hand: Number(fd.get("on_hand")),
        notes: String(fd.get("notes") || ""),
        created_by: user.id,
      });

      if (error) throw error;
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

      window.location.reload();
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

      window.location.reload();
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
                setTab(item.id);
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
              <h2>Quản lý dòng tiền</h2>

              <form onSubmit={addCash}>
                <div className="row">
                  <div className="field">
                    <label>Ngày</label>
                    <input
                      type="date"
                      name="date"
                      required
                      defaultValue={new Date().toISOString().slice(0, 10)}
                    />
                  </div>

                  <div className="field">
                    <label>Loại giao dịch</label>
                    <select name="direction" required>
                      <option value="in">Thu tiền</option>
                      <option value="out">Chi tiền</option>
                      <option value="transfer">Chuyển khoản</option>
                    </select>
                  </div>
                </div>

                <div className="field">
                  <label>Nội dung</label>
                  <input
                    name="description"
                    required
                    placeholder="Nhập nội dung giao dịch"
                  />
                </div>

                <div className="field">
                  <label>Người thực hiện</label>
                  <select
                    name="contributor"
                    required
                    defaultValue=""
                  >
                    <option value="" disabled>
                      -- Chọn người thực hiện --
                    </option>
                    {members.map((m: any) => (
                      <option key={m.user_id} value={m.display_name}>
                        {m.display_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label>Số tiền (đ)</label>
                  <input
                    name="amount"
                    type="number"
                    min="1"
                    required
                    placeholder="Nhập số tiền"
                  />
                </div>

                <button className="btn" disabled={busy}>
                  {busy ? "Đang lưu..." : "Lưu giao dịch"}
                </button>
              </form>

              <h3>Danh sách giao dịch</h3>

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
                  {cash.map((x) => (
                    <tr key={x.id}>
                      <td>{x.occurred_at}</td>
                      <td>{x.description}</td>
                      <td><DirectionLabel value={x.direction} /></td>
                      <td>{x.contributor || "Chưa xác định"}</td>
                      <td>{money(x.amount)}</td>
                    </tr>
                  ))}

                  {!cash.length && (
                    <tr>
                      <td colSpan={5}>Chưa có giao dịch</td>
                    </tr>
                  )}
                </tbody>
              </table>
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
                      defaultValue={new Date().toISOString().slice(0, 10)}
                    />
                  </div>

                  <div className="field">
                    <label>Loại</label>
                    <select name="kind">
                      <option value="topup">Nạp ví</option>
                      <option value="spend">Facebook tiêu thực tế</option>
                    </select>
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
                    <label>Tồn kho ban đầu</label>
                    <input
                      name="on_hand"
                      type="number"
                      min="0"
                      required
                      defaultValue="0"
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
                        {Number(x.on_hand) <= Number(x.min_stock)
                          ? "Sắp hết hàng"
                          : "Còn hàng"}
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
                        {new Date(x.occurred_at).toLocaleString("vi-VN")}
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
