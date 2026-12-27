'use client';
import { useEffect, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Cash = {
  id: string;
  occurred_at: string;
  created_at?: string | null;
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
  orderItems: any[];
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

// Hiển thị ngày giờ theo múi giờ Việt Nam. Nếu chỉ có ngày (YYYY-MM-DD),
// giữ nguyên ngày và không tự tạo giờ giả.
function formatDateTime(value?: string | null) {
  if (!value) return "—";

  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (dateOnly) {
    const [year, month, day] = value.split("-");
    return `${day}/${month}/${year}`;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export default function Dashboard({
  email,
  displayName,
  cash,
  orders,
  orderItems,
  ads,
  products,
  audit,
  members,
}: DashboardProps) {
  const [tab, setTab] = useState<Tab>("overview");
  const [orderPage, setOrderPage] = useState(1);
  const [orderSearch, setOrderSearch] = useState("");
  const ordersPerPage = 20;

  // Gom các dòng sản phẩm theo đơn để hiển thị tên và số lượng ngay trong bảng.
  const orderItemsByOrder = new Map<string, any[]>();
  for (const item of orderItems) {
    const key = String(item.order_id || "");
    if (!key) continue;
    const current = orderItemsByOrder.get(key) || [];
    current.push(item);
    orderItemsByOrder.set(key, current);
  }

  const normalizedOrderSearch = orderSearch.trim().toLocaleLowerCase("vi-VN");
  const filteredOrders = orders
    .filter((order) => {
      if (!normalizedOrderSearch) return true;
      const items = orderItemsByOrder.get(String(order.id)) || [];
      const searchable = [
        order.order_code,
        ...items.flatMap((item) => [item.product_name, item.sku]),
      ]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("vi-VN");
      return searchable.includes(normalizedOrderSearch);
    })
    // Đơn mới nhất lên đầu; đơn thiếu ngày được đưa xuống cuối.
    .sort((a, b) => {
      const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return dateB - dateA;
    });

  const orderPageCount = Math.max(
    1,
    Math.ceil(filteredOrders.length / ordersPerPage)
  );

  const safeOrderPage = Math.min(orderPage, orderPageCount);

  const paginatedOrders = filteredOrders.slice(
    (safeOrderPage - 1) * ordersPerPage,
    safeOrderPage * ordersPerPage
  );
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
  const [stockProduct, setStockProduct] = useState<any | null>(null);
  const [adjustProduct, setAdjustProduct] = useState<any | null>(null);
  const [editProduct, setEditProduct] = useState<any | null>(null);
  const [historyProduct, setHistoryProduct] = useState<any | null>(null);
  const [stockHistory, setStockHistory] = useState<any[]>([]);

  function notify(message: string) {
    setErr("");
    setSuccess(message);
  }

  // Tự ẩn Toast sau 4 giây. Lỗi được ưu tiên hiển thị màu đỏ.
  useEffect(() => {
    if (!err && !success) return;

    const timer = window.setTimeout(() => {
      setErr("");
      setSuccess("");
    }, 4000);

    return () => window.clearTimeout(timer);
  }, [err, success]);

  const money = (n: number) =>
    new Intl.NumberFormat("vi-VN").format(Number(n) || 0) + "đ";

  const revenue = orders
    .filter((x) => Number(x.pancake_status) === 3)
    .reduce((s, x) => s + Number(x.total_amount || 0), 0);

  const spend = ads
    .filter((x) => x.kind === "spend")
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

  const walletTopups = cash.filter(
    (x) => x.direction === "in" && x.category === "wallet_topup"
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

  // TẠO SẢN PHẨM MỚI
  async function addProduct(e: FormEvent<HTMLFormElement>) {
    await submit(e, async (fd) => {
      const { supabase, user, shopId } = await getShop();

      const sku = String(fd.get("sku") || "").trim().toUpperCase();
      const name = String(fd.get("name") || "").trim();
      const unit = String(fd.get("unit") || "").trim();
      const costPrice = Number(fd.get("cost_price"));
      const quantity = Number(fd.get("on_hand"));
      const minStock = Number(fd.get("min_stock"));
      const notes = String(fd.get("notes") || "").trim();
      const date = String(fd.get("date") || getTodayVN());

      if (!sku || !name || !unit) {
        throw new Error("Vui lòng nhập SKU, tên và đơn vị sản phẩm.");
      }

      if (
        !Number.isFinite(quantity) ||
        quantity < 0 ||
        !Number.isInteger(quantity)
      ) {
        throw new Error("Số lượng tồn đầu phải là số nguyên không âm.");
      }

      if (!Number.isFinite(costPrice) || costPrice < 0) {
        throw new Error("Giá nhập không hợp lệ.");
      }

      if (
        !Number.isFinite(minStock) ||
        minStock < 0 ||
        !Number.isInteger(minStock)
      ) {
        throw new Error("Mức tồn kho tối thiểu không hợp lệ.");
      }

      const { data: existing, error: findError } = await supabase
        .from("products")
        .select("id")
        .eq("shop_id", shopId)
        .eq("sku", sku)
        .maybeSingle();

      if (findError) throw findError;

      if (existing) {
        throw new Error(
          "SKU này đã tồn tại. Hãy dùng nút Nhập thêm ở danh sách sản phẩm."
        );
      }

      const { data: created, error } = await supabase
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
        })
        .select("id")
        .single();

      if (error) throw error;

      if (quantity > 0) {
        const { error: movementError } = await supabase
          .from("stock_movements")
          .insert({
            shop_id: shopId,
            product_id: created.id,
            occurred_at: date,
            movement_type: "receipt",
            quantity,
            unit_cost: costPrice,
            reference: "Tồn kho ban đầu",
            note: notes || "Khởi tạo sản phẩm",
            created_by: user.id,
          });

        if (movementError) {
          await supabase
            .from("products")
            .delete()
            .eq("id", created.id)
            .eq("shop_id", shopId);

          throw new Error(
            `Tạo sản phẩm được nhưng không ghi được lịch sử nhập kho: ${movementError.message}. Đã thử hoàn tác sản phẩm.`
          );
        }
      }

      notify("Đã tạo sản phẩm mới và ghi nhận tồn kho ban đầu.");
    });
  }

  // NHẬP THÊM HÀNG VÀO SẢN PHẨM ĐÃ CÓ
  async function addStock(e: FormEvent<HTMLFormElement>) {
    await submit(e, async (fd) => {
      if (!stockProduct) {
        throw new Error("Chưa chọn sản phẩm cần nhập.");
      }

      const { supabase } = await getShop();
      const quantity = Number(fd.get("quantity"));
      const unitCost = Number(fd.get("unit_cost"));

      if (!Number.isInteger(quantity) || quantity <= 0) {
        throw new Error("Số lượng nhập phải là số nguyên lớn hơn 0.");
      }

      if (!Number.isFinite(unitCost) || unitCost < 0) {
        throw new Error("Giá nhập không hợp lệ.");
      }

      const { error } = await supabase.rpc("receive_stock", {
        p_product_id: stockProduct.id,
        p_occurred_at: String(fd.get("date") || getTodayVN()),
        p_quantity: quantity,
        p_unit_cost: unitCost,
        p_reference: String(fd.get("reference") || "") || null,
        p_note: String(fd.get("note") || "") || null,
      });

      if (error) throw new Error(error.message);

      setStockProduct(null);
      notify(
        `Đã nhập thêm ${quantity} ${stockProduct.unit} cho ${stockProduct.name}.`
      );
    });
  }

  // ĐIỀU CHỈNH TĂNG / GIẢM TỒN KHO CÓ LƯU LỊCH SỬ
  async function adjustStock(e: FormEvent<HTMLFormElement>) {
    await submit(e, async (fd) => {
      if (!adjustProduct) throw new Error("Chưa chọn sản phẩm cần điều chỉnh.");

      const { supabase } = await getShop();
      const direction = String(fd.get("direction") || "");
      const quantity = Number(fd.get("quantity"));
      const reason = String(fd.get("note") || "").trim();

      if (!["in", "out"].includes(direction)) {
        throw new Error("Loại điều chỉnh không hợp lệ.");
      }
      if (!Number.isInteger(quantity) || quantity <= 0) {
        throw new Error("Số lượng điều chỉnh phải là số nguyên lớn hơn 0.");
      }
      if (!reason) throw new Error("Vui lòng ghi lý do điều chỉnh.");

      const { error } = await supabase.rpc("adjust_stock", {
        p_product_id: adjustProduct.id,
        p_occurred_at: String(fd.get("date") || getTodayVN()),
        p_direction: direction,
        p_quantity: quantity,
        p_reference: String(fd.get("reference") || "") || null,
        p_note: reason,
      });

      if (error) throw new Error(error.message);

      const productName = adjustProduct.name;
      const unit = adjustProduct.unit;
      setAdjustProduct(null);
      notify(`Đã điều chỉnh ${direction === "in" ? "tăng" : "giảm"} ${quantity} ${unit} cho ${productName}.`);
    });
  }

  // SỬA THÔNG TIN SẢN PHẨM, KHÔNG THAY ĐỔI SỐ TỒN
  async function updateProduct(e: FormEvent<HTMLFormElement>) {
    await submit(e, async (fd) => {
      if (!editProduct) {
        throw new Error("Chưa chọn sản phẩm cần sửa.");
      }

      const { supabase, shopId } = await getShop();
      const sku = String(fd.get("sku") || "").trim().toUpperCase();
      const name = String(fd.get("name") || "").trim();
      const unit = String(fd.get("unit") || "").trim();
      const costPrice = Number(fd.get("cost_price"));
      const minStock = Number(fd.get("min_stock"));

      if (!sku || !name || !unit) {
        throw new Error("Vui lòng nhập đầy đủ SKU, tên và đơn vị.");
      }

      if (
        !Number.isFinite(costPrice) ||
        costPrice < 0 ||
        !Number.isFinite(minStock) ||
        minStock < 0
      ) {
        throw new Error("Giá nhập hoặc tồn tối thiểu không hợp lệ.");
      }

      const { data: duplicate, error: duplicateError } = await supabase
        .from("products")
        .select("id")
        .eq("shop_id", shopId)
        .eq("sku", sku)
        .neq("id", editProduct.id)
        .maybeSingle();

      if (duplicateError) throw duplicateError;

      if (duplicate) {
        throw new Error("SKU này đã được sử dụng bởi sản phẩm khác.");
      }

      const { error } = await supabase
        .from("products")
        .update({
          sku,
          name,
          unit,
          cost_price: costPrice,
          min_stock: minStock,
          notes: String(fd.get("notes") || "").trim(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", editProduct.id)
        .eq("shop_id", shopId);

      if (error) throw error;

      setEditProduct(null);
      notify("Đã cập nhật thông tin sản phẩm. Số tồn kho được giữ nguyên.");
    });
  }

  async function showStockHistory(product: any) {
    setBusy(true);
    setErr("");
    setHistoryProduct(product);

    try {
      const { supabase, shopId } = await getShop();

      const { data, error } = await supabase
        .from("stock_movements")
        .select("*")
        .eq("shop_id", shopId)
        .eq("product_id", product.id)
        .order("occurred_at", { ascending: false })
        .order("created_at", { ascending: false });

      if (error) throw error;

      setStockHistory(data || []);
    } catch (error: any) {
      setErr(error.message || "Không tải được lịch sử kho.");
      setHistoryProduct(null);
    } finally {
      setBusy(false);
    }
  }

  // ĐỒNG BỘ ĐƠN HÀNG PANCAKE
  async function syncPancake() {
    setBusy(true);
    setErr("");
    setSuccess("");

    try {
      const response = await fetch("/api/pancake/sync", {
        method: "POST",
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Không thể đồng bộ Pancake.");
      }

      notify(
        `Đồng bộ hoàn tất: ${result.inserted} đơn mới, ${result.updated} đơn cập nhật.`
      );

      refreshData();
    } catch (error: any) {
      setErr(error.message || "Có lỗi khi đồng bộ Pancake.");
    } finally {
      setBusy(false);
    }
  }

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

  // XÁC NHẬN ĐÃ NHẬN HÀNG HOÀN VÀ CỘNG LẠI KHO
  async function confirmCustomerReturn(order: any) {
    const orderLabel = order.order_code || order.id;
    const confirmed = window.confirm(
      `Xác nhận shop đã nhận thực tế hàng hoàn của đơn ${orderLabel}?\\n\\n` +
      "Hệ thống sẽ cộng lại đúng số lượng đã xuất kho trước đó. " +
      "Thao tác này không thể cộng trùng."
    );

    if (!confirmed) return;

    setBusy(true);
    setErr("");
    setSuccess("");

    try {
      const { supabase } = await getShop();
      const { data, error } = await supabase.rpc(
        "confirm_pancake_customer_return",
        { p_order_id: order.id }
      );

      if (error) throw new Error(error.message);

      const returnedItems = Number(data?.returned_items || 0);
      const returnedQuantity = Number(data?.returned_quantity || 0);

      notify(
        returnedItems > 0
          ? `Đã nhập lại ${returnedQuantity} sản phẩm thuộc ${returnedItems} dòng hàng của đơn ${orderLabel}.`
          : data?.message || `Đơn ${orderLabel} đã được xác nhận trước đó.`
      );

      refreshData();
    } catch (error: any) {
      setErr(error.message || "Không thể xác nhận hàng hoàn.");
    } finally {
      setBusy(false);
    }
  }

  // CHỈ XÓA SẢN PHẨM CHƯA PHÁT SINH LỊCH SỬ KHO / ĐƠN HÀNG
  async function deleteProduct(id: string) {
    if (
      !window.confirm(
        "Bạn có chắc muốn xóa sản phẩm này? Sản phẩm đã có lịch sử kho hoặc đơn hàng sẽ không thể xóa."
      )
    ) {
      return;
    }

    setBusy(true);
    setErr("");
    setSuccess("");

    try {
      const { supabase, shopId } = await getShop();

      const { count: movementCount, error: movementError } = await supabase
        .from("stock_movements")
        .select("id", { count: "exact", head: true })
        .eq("shop_id", shopId)
        .eq("product_id", id);

      if (movementError) throw movementError;

      if ((movementCount || 0) > 0) {
        throw new Error(
          "Không thể xóa: sản phẩm đã có lịch sử nhập/xuất kho. Hãy giữ sản phẩm để bảo toàn lịch sử."
        );
      }

      const { count: itemCount, error: itemError } = await supabase
        .from("order_items")
        .select("id", { count: "exact", head: true })
        .eq("product_id", id);

      if (itemError) throw itemError;

      if ((itemCount || 0) > 0) {
        throw new Error(
          "Không thể xóa: sản phẩm đã được sử dụng trong đơn hàng."
        );
      }

      const { error } = await supabase
        .from("products")
        .delete()
        .eq("id", id)
        .eq("shop_id", shopId);

      if (error) throw error;

      notify("Đã xóa sản phẩm.");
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

  function getOrderStatusStyle(status: string) {
    const styles: Record<
      string,
      { label: string; color: string; background: string }
    > = {
      pending: {
        label: "Chờ xử lý",
        color: "#92400e",
        background: "#fef3c7",
      },
      confirmed: {
        label: "Đã xác nhận",
        color: "#1d4ed8",
        background: "#dbeafe",
      },
      shipping: {
        label: "Đang giao",
        color: "#6d28d9",
        background: "#ede9fe",
      },
      delivered: {
        label: "Đã giao",
        color: "#166534",
        background: "#dcfce7",
      },
      cancelled: {
        label: "Đã hủy",
        color: "#991b1b",
        background: "#fee2e2",
      },
    };

    return (
      styles[status] || {
        label: status || "Chưa xác định",
        color: "#475569",
        background: "#f1f5f9",
      }
    );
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
          <div className="muted">SHOP FACEBOOK · QUẢN LÝ KINH DOANH</div>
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

          {(err || success) && (
            <div
              role={err ? "alert" : "status"}
              aria-live={err ? "assertive" : "polite"}
              style={{
                position: "fixed",
                top: 20,
                right: 20,
                zIndex: 3000,
                width: "min( calc(100vw - 32px), 420px)",
                display: "flex",
                alignItems: "flex-start",
                gap: 12,
                padding: "16px 18px",
                borderRadius: 12,
                color: err ? "#991b1b" : "#166534",
                background: err ? "#fef2f2" : "#f0fdf4",
                border: `1px solid ${err ? "#fecaca" : "#bbf7d0"}`,
                boxShadow: "0 12px 35px rgba(15, 23, 42, 0.16)",
                fontSize: 14,
                fontWeight: 600,
                lineHeight: 1.5,
              }}
            >
              <span aria-hidden="true" style={{ fontSize: 19, lineHeight: 1 }}>
                {err ? "⚠" : "✓"}
              </span>
              <span style={{ flex: 1, overflowWrap: "anywhere" }}>
                {err || success}
              </span>
              <button
                type="button"
                aria-label="Đóng thông báo"
                onClick={() => {
                  setErr("");
                  setSuccess("");
                }}
                style={{
                  border: 0,
                  background: "transparent",
                  color: "inherit",
                  cursor: "pointer",
                  padding: 0,
                  fontSize: 20,
                  lineHeight: 1,
                }}
              >
                ×
              </button>
            </div>
          )}

          {/* TỔNG QUAN */}
          {tab === "overview" && (
            <>
              <div className="cards">
                <div className="metric">
                  <small>Doanh thu đơn đã giao</small>
                  <strong>{money(revenue)}</strong>
                </div>
                <div className="metric">
                  <small>Số dư quỹ chung</small>
                  <strong>{money(walletBalance)}</strong>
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
                      <th>Ngày giờ</th>
                      <th>Nội dung</th>
                      <th>Loại</th>
                      <th>Người thực hiện</th>
                      <th>Số tiền</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cash.slice(0, 8).map((x) => (
                      <tr key={x.id}>
                        <td>{formatDateTime(x.created_at || x.occurred_at)}</td>
                        <td>{x.description}</td>
                        <td>
                          <DirectionLabel value={x.direction} />
                        </td>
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
                    <option value="" disabled>
                      Chọn người thực hiện
                    </option>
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
                    <th>Ngày giờ</th>
                    <th>Người nạp</th>
                    <th>Nội dung</th>
                    <th>Số tiền</th>
                  </tr>
                </thead>
                <tbody>
                  {walletTopups.map((x) => (
                    <tr key={x.id}>
                      <td>{formatDateTime(x.created_at || x.occurred_at)}</td>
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
                    <th>Ngày giờ</th>
                    <th>Nội dung</th>
                    <th>Người thực hiện</th>
                    <th>Loại</th>
                    <th>Số tiền</th>
                  </tr>
                </thead>
                <tbody>
                  {cash.map((x) => (
                    <tr key={x.id}>
                      <td>{formatDateTime(x.created_at || x.occurred_at)}</td>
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
                  <small>Tổng chi phí quảng cáo</small>
                  <strong>{money(spend)}</strong>
                </div>
                <div className="metric">
                  <small>Số dư quỹ ngân hàng chung</small>
                  <strong>{money(walletBalance)}</strong>
                </div>
              </div>

              <p className="muted">
                Quảng cáo sử dụng trực tiếp quỹ chung của Shop HC. Khi lưu một
                khoản chi, hệ thống ghi vào sổ quảng cáo và trừ khỏi quỹ chung
                đúng một lần. Không có ví Ads hoặc thao tác nạp ví riêng.
              </p>

              <h3>Ghi nhận chi phí quảng cáo</h3>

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
                    <label>Nguồn tiền</label>
                    <input value="Quỹ ngân hàng chung Shop HC" readOnly />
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

              <h3>Lịch sử chi phí quảng cáo</h3>

              <table className="table">
                <thead>
                  <tr>
                    <th>Ngày giờ</th>
                    <th>Số tiền chi</th>
                    <th>Người phụ trách</th>
                    <th>Ghi chú</th>
                  </tr>
                </thead>
                <tbody>
                  {ads
                    .filter((x) => x.kind === "spend")
                    .map((x) => (
                      <tr key={x.id}>
                        <td>{formatDateTime(x.created_at || x.occurred_at)}</td>
                        <td>{money(x.amount)}</td>
                        <td>{x.contributor || "-"}</td>
                        <td>{x.note || "-"}</td>
                      </tr>
                    ))}
                  {!ads.some((x) => x.kind === "spend") && (
                    <tr>
                      <td colSpan={4}>Chưa có khoản chi quảng cáo.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </Panel>
          )}

          {/* ĐƠN HÀNG */}
          {tab === "orders" && (
            <Panel>
              <h2>Quản lý đơn hàng</h2>

              <div style={{ marginBottom: 20 }}>
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={syncPancake}
                >
                  {busy ? "Đang đồng bộ..." : "Đồng bộ Pancake POS"}
                </button>

                <p className="muted">
                  Lấy đơn tháng 12/2026 của Fanpage SHOP MẸ & BÉ.
                </p>
              </div>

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

              <div className="field" style={{ maxWidth: 520, marginBottom: 16 }}>
                <label htmlFor="order-search">Tìm kiếm đơn hàng</label>
                <input
                  id="order-search"
                  type="search"
                  value={orderSearch}
                  placeholder="Nhập mã đơn hoặc tên sản phẩm..."
                  onChange={(e) => {
                    setOrderSearch(e.target.value);
                    setOrderPage(1);
                  }}
                />
              </div>

              <div style={{ overflowX: "auto" }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Mã đơn</th>
                      <th>Sản phẩm</th>
                      <th>Ngày giờ tạo</th>
                      <th>Tổng tiền</th>
                      <th>Trạng thái</th>
                      <th>Cập nhật trạng thái</th>
                      <th>Hàng hoàn</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedOrders.map((x) => {
                      const status = getOrderStatusStyle(x.status);
                      const items = orderItemsByOrder.get(String(x.id)) || [];

                      return (
                        <tr key={x.id}>
                          <td>{x.order_code || x.id.slice(0, 8)}</td>
                          <td style={{ minWidth: 220 }}>
                            {items.length ? (
                              <div style={{ display: "grid", gap: 4 }}>
                                {items.map((item) => (
                                  <div key={item.id}>
                                    <strong>{item.product_name || "Sản phẩm chưa rõ tên"}</strong>
                                    <span className="muted"> × {Number(item.quantity || 0)}</span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <span className="muted">Chưa có thông tin sản phẩm</span>
                            )}
                          </td>
                          <td>{formatDateTime(x.created_at)}</td>
                          <td>{money(x.total_amount)}</td>
                          <td>
                            <span
                              style={{
                                display: "inline-block",
                                padding: "6px 12px",
                                borderRadius: 20,
                                color: status.color,
                                background: status.background,
                                fontWeight: 600,
                                fontSize: 13,
                                whiteSpace: "nowrap",
                              }}
                            >
                              {status.label}
                            </span>
                          </td>
                          <td>
                            <select
                              value={x.status}
                              disabled={busy}
                              onChange={(e) =>
                                updateOrder(x.id, e.target.value)
                              }
                              style={{
                                padding: "8px 10px",
                                borderRadius: 8,
                                border: "1px solid #d1d5db",
                                background: "#fff",
                                minWidth: 140,
                                cursor: busy ? "not-allowed" : "pointer",
                              }}
                            >
                              <option value="pending">Chờ xử lý</option>
                              <option value="confirmed">Đã xác nhận</option>
                              <option value="shipping">Đang giao</option>
                              <option value="delivered">Đã giao</option>
                              <option value="cancelled">Đã hủy</option>
                            </select>
                          </td>
                          <td>
                            {Number(x.pancake_status) === 5 ? (
                              x.return_stock_confirmed_at ? (
                                <span
                                  style={{
                                    color: "#166534",
                                    fontWeight: 600,
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  ✓ Đã nhập lại kho
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  className="btn"
                                  disabled={busy}
                                  onClick={() => confirmCustomerReturn(x)}
                                  style={{ whiteSpace: "nowrap" }}
                                >
                                  Xác nhận đã nhận hàng
                                </button>
                              )
                            ) : (
                              <span className="muted">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {!filteredOrders.length && (
                      <tr>
                        <td colSpan={7}>
                          {orders.length
                            ? "Không tìm thấy đơn hàng phù hợp."
                            : "Chưa có đơn hàng"}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {filteredOrders.length > 0 && (
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 12,
                    marginTop: 16,
                  }}
                >
                  <span className="muted">
                    Đang xem {(safeOrderPage - 1) * ordersPerPage + 1}
                    {" – "}
                    {Math.min(safeOrderPage * ordersPerPage, filteredOrders.length)}
                    {" / "}
                    {filteredOrders.length} đơn hàng
                  </span>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 8,
                    }}
                  >
                    <button
                      type="button"
                      className="btn secondary"
                      disabled={safeOrderPage <= 1}
                      onClick={() =>
                        setOrderPage((page) => Math.max(1, page - 1))
                      }
                    >
                      ← Trước
                    </button>

                    <strong>
                      Trang {safeOrderPage} / {orderPageCount}
                    </strong>

                    <button
                      type="button"
                      className="btn secondary"
                      disabled={safeOrderPage >= orderPageCount}
                      onClick={() =>
                        setOrderPage((page) =>
                          Math.min(orderPageCount, page + 1)
                        )
                      }
                    >
                      Sau →
                    </button>
                  </div>
                </div>
              )}

              {/* orderItems đã được nhận từ app/page.tsx và sẵn sàng
                  cho phần xử lý chi tiết đơn hàng ở bước tiếp theo. */}
              <div hidden>{orderItems.length}</div>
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

              <h3>Thêm sản phẩm mới</h3>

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
                    <label>Giá nhập ban đầu</label>
                    <input
                      name="cost_price"
                      type="number"
                      min="0"
                      step="1"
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
                      step="1"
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
                      step="1"
                      required
                      defaultValue="5"
                    />
                  </div>
                </div>

                <div className="row">
                  <div className="field">
                    <label>Ngày nhập ban đầu</label>
                    <input
                      name="date"
                      type="date"
                      defaultValue={getTodayVN()}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Ghi chú</label>
                    <input name="notes" />
                  </div>
                </div>

                <button className="btn" disabled={busy}>
                  {busy ? "Đang lưu..." : "Tạo sản phẩm"}
                </button>
              </form>

              {stockProduct && (
                <div
                  role="presentation"
                  onClick={() => !busy && setStockProduct(null)}
                  style={{
                    position: "fixed",
                    inset: 0,
                    zIndex: 1000,
                    background: "rgba(15, 23, 42, 0.58)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: 16,
                  }}
                >
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="stock-modal-title"
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      width: "min(100%, 680px)",
                      maxHeight: "90vh",
                      overflowY: "auto",
                      background: "var(--panel, #fff)",
                      borderRadius: 16,
                      padding: 24,
                      boxShadow: "0 24px 70px rgba(0,0,0,.28)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        gap: 16,
                      }}
                    >
                      <div>
                        <h3
                          id="stock-modal-title"
                          style={{ marginTop: 0, marginBottom: 8 }}
                        >
                          Nhập thêm hàng
                        </h3>
                        <strong>
                          {stockProduct.name} ({stockProduct.sku})
                        </strong>
                        <p className="muted">
                          Tồn hiện tại: {stockProduct.on_hand}{" "}
                          {stockProduct.unit}. Phiếu nhập sẽ được lưu vào lịch
                          sử kho.
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn secondary"
                        disabled={busy}
                        onClick={() => setStockProduct(null)}
                      >
                        Đóng
                      </button>
                    </div>

                    <form onSubmit={addStock}>
                      <div className="row">
                        <div className="field">
                          <label>Ngày nhập</label>
                          <input
                            name="date"
                            type="date"
                            defaultValue={getTodayVN()}
                            required
                          />
                        </div>
                        <div className="field">
                          <label>
                            Số lượng nhập ({stockProduct.unit})
                          </label>
                          <input
                            name="quantity"
                            type="number"
                            min="1"
                            step="1"
                            required
                            autoFocus
                          />
                        </div>
                      </div>

                      <div className="row">
                        <div className="field">
                          <label>Giá nhập / đơn vị</label>
                          <input
                            name="unit_cost"
                            type="number"
                            min="0"
                            step="1"
                            defaultValue={stockProduct.cost_price || 0}
                            required
                          />
                        </div>
                        <div className="field">
                          <label>Mã phiếu / tham chiếu</label>
                          <input
                            name="reference"
                            placeholder="Ví dụ: PN001 hoặc tên nhà cung cấp"
                          />
                        </div>
                      </div>

                      <div className="field">
                        <label>Ghi chú</label>
                        <input
                          name="note"
                          placeholder="Thông tin thêm về lần nhập này"
                        />
                      </div>

                      <div
                        style={{
                          display: "flex",
                          justifyContent: "flex-end",
                          gap: 8,
                          marginTop: 16,
                        }}
                      >
                        <button
                          type="button"
                          className="btn secondary"
                          disabled={busy}
                          onClick={() => setStockProduct(null)}
                        >
                          Hủy
                        </button>
                        <button className="btn" disabled={busy}>
                          {busy ? "Đang lưu..." : "Lưu phiếu nhập"}
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}

              {adjustProduct && (
                <div
                  role="presentation"
                  onClick={() => !busy && setAdjustProduct(null)}
                  style={{
                    position: "fixed", inset: 0, zIndex: 1000,
                    background: "rgba(15, 23, 42, 0.58)", display: "flex",
                    alignItems: "center", justifyContent: "center", padding: 16,
                  }}
                >
                  <div
                    role="dialog" aria-modal="true" aria-labelledby="adjust-modal-title"
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      width: "min(100%, 620px)", maxHeight: "90vh", overflowY: "auto",
                      background: "var(--panel, #fff)", borderRadius: 16, padding: 24,
                      boxShadow: "0 24px 70px rgba(0,0,0,.28)",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 }}>
                      <div>
                        <h3 id="adjust-modal-title" style={{ marginTop: 0, marginBottom: 8 }}>Điều chỉnh tồn kho</h3>
                        <strong>{adjustProduct.name} ({adjustProduct.sku})</strong>
                        <p className="muted">Tồn hiện tại: {adjustProduct.on_hand} {adjustProduct.unit}. Hệ thống sẽ lưu lịch sử điều chỉnh.</p>
                      </div>
                      <button type="button" className="btn secondary" disabled={busy} onClick={() => setAdjustProduct(null)}>Đóng</button>
                    </div>
                    <form onSubmit={adjustStock}>
                      <div className="row">
                        <div className="field">
                          <label>Loại điều chỉnh</label>
                          <select name="direction" defaultValue="out" required>
                            <option value="out">Giảm tồn kho</option>
                            <option value="in">Tăng tồn kho</option>
                          </select>
                        </div>
                        <div className="field">
                          <label>Số lượng ({adjustProduct.unit})</label>
                          <input name="quantity" type="number" min="1" step="1" required autoFocus />
                        </div>
                      </div>
                      <div className="field">
                        <label>Ngày điều chỉnh</label>
                        <input name="date" type="date" defaultValue={getTodayVN()} required />
                      </div>
                      <div className="field">
                        <label>Mã phiếu / tham chiếu (không bắt buộc)</label>
                        <input name="reference" placeholder="Ví dụ: DC-001" />
                      </div>
                      <div className="field">
                        <label>Lý do điều chỉnh (bắt buộc)</label>
                        <input name="note" required placeholder="Ví dụ: Nhập nhầm phiếu PN-TEST-001" />
                      </div>
                      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
                        <button type="button" className="btn secondary" disabled={busy} onClick={() => setAdjustProduct(null)}>Hủy</button>
                        <button className="btn" disabled={busy}>{busy ? "Đang lưu..." : "Lưu điều chỉnh"}</button>
                      </div>
                    </form>
                  </div>
                </div>
              )}

              {editProduct && (
                <div
                  role="presentation"
                  onClick={() => !busy && setEditProduct(null)}
                  style={{
                    position: "fixed",
                    inset: 0,
                    zIndex: 1000,
                    background: "rgba(15, 23, 42, 0.58)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: 16,
                  }}
                >
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="edit-modal-title"
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      width: "min(100%, 680px)",
                      maxHeight: "90vh",
                      overflowY: "auto",
                      background: "var(--panel, #fff)",
                      borderRadius: 16,
                      padding: 24,
                      boxShadow: "0 24px 70px rgba(0,0,0,.28)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        gap: 16,
                      }}
                    >
                      <div>
                        <h3
                          id="edit-modal-title"
                          style={{ marginTop: 0, marginBottom: 8 }}
                        >
                          Sửa sản phẩm
                        </h3>
                        <strong>
                          {editProduct.name} ({editProduct.sku})
                        </strong>
                        <p className="muted">
                          Chỉnh sửa thông tin không làm thay đổi số lượng tồn
                          kho.
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn secondary"
                        disabled={busy}
                        onClick={() => setEditProduct(null)}
                      >
                        Đóng
                      </button>
                    </div>

                    <form key={editProduct.id} onSubmit={updateProduct}>
                      <div className="row">
                        <div className="field">
                          <label>Mã SKU</label>
                          <input
                            name="sku"
                            defaultValue={editProduct.sku}
                            required
                          />
                        </div>
                        <div className="field">
                          <label>Tên sản phẩm</label>
                          <input
                            name="name"
                            defaultValue={editProduct.name}
                            required
                          />
                        </div>
                      </div>

                      <div className="row">
                        <div className="field">
                          <label>Đơn vị</label>
                          <input
                            name="unit"
                            defaultValue={editProduct.unit}
                            required
                          />
                        </div>
                        <div className="field">
                          <label>Giá nhập hiện tại</label>
                          <input
                            name="cost_price"
                            type="number"
                            min="0"
                            step="1"
                            defaultValue={editProduct.cost_price}
                            required
                          />
                        </div>
                      </div>

                      <div className="row">
                        <div className="field">
                          <label>Tồn kho tối thiểu</label>
                          <input
                            name="min_stock"
                            type="number"
                            min="0"
                            step="1"
                            defaultValue={editProduct.min_stock}
                            required
                          />
                        </div>
                        <div className="field">
                          <label>Ghi chú</label>
                          <input
                            name="notes"
                            defaultValue={editProduct.notes || ""}
                          />
                        </div>
                      </div>

                      <div
                        style={{
                          display: "flex",
                          justifyContent: "flex-end",
                          gap: 8,
                          marginTop: 16,
                        }}
                      >
                        <button
                          type="button"
                          className="btn secondary"
                          disabled={busy}
                          onClick={() => setEditProduct(null)}
                        >
                          Hủy
                        </button>
                        <button className="btn" disabled={busy}>
                          {busy ? "Đang lưu..." : "Lưu thay đổi"}
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}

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
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((x) => (
                    <tr key={x.id}>
                      <td>{x.sku}</td>
                      <td>{x.name}</td>
                      <td>{x.unit}</td>
                      <td>{money(x.cost_price)}</td>
                      <td>
                        <strong>
                          {Number(x.on_hand || 0)} {x.unit}
                        </strong>
                      </td>
                      <td>
                        <div className="muted">
                          {Number(x.on_hand || 0) <=
                            Number(x.min_stock || 0)
                            ? "Sắp hết hàng"
                            : "Còn hàng"}
                        </div>
                      </td>
                      <td>
                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            gap: 6,
                          }}
                        >
                          <button
                            type="button"
                            className="btn"
                            disabled={busy}
                            onClick={() => {
                              setStockProduct(x);
                              setEditProduct(null);
                            }}
                          >
                            Nhập thêm
                          </button>
                          <button
                            type="button"
                            className="btn secondary"
                            disabled={busy}
                            onClick={() => {
                              setAdjustProduct(x);
                              setStockProduct(null);
                              setEditProduct(null);
                            }}
                          >
                            Điều chỉnh tồn
                          </button>
                          <button
                            type="button"
                            className="btn secondary"
                            disabled={busy}
                            onClick={() => {
                              setEditProduct(x);
                              setStockProduct(null);
                            }}
                          >
                            Sửa
                          </button>
                          <button
                            type="button"
                            className="btn secondary"
                            disabled={busy}
                            onClick={() => showStockHistory(x)}
                          >
                            Lịch sử
                          </button>
                          <button
                            type="button"
                            className="btn secondary"
                            disabled={busy}
                            onClick={() => deleteProduct(x.id)}
                          >
                            Xóa
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!products.length && (
                    <tr>
                      <td colSpan={7}>Chưa có sản phẩm</td>
                    </tr>
                  )}
                </tbody>
              </table>

              {historyProduct && (
                <div
                  role="presentation"
                  onClick={() => {
                    setHistoryProduct(null);
                    setStockHistory([]);
                  }}
                  style={{
                    position: "fixed",
                    inset: 0,
                    zIndex: 1001,
                    background: "rgba(15, 23, 42, 0.58)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: 16,
                  }}
                >
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="history-modal-title"
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      width: "min(100%, 900px)",
                      maxHeight: "90vh",
                      overflowY: "auto",
                      background: "var(--panel, #fff)",
                      borderRadius: 16,
                      padding: 24,
                      boxShadow: "0 24px 70px rgba(0,0,0,.28)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        gap: 16,
                      }}
                    >
                      <div>
                        <h3
                          id="history-modal-title"
                          style={{ marginTop: 0, marginBottom: 8 }}
                        >
                          Lịch sử kho
                        </h3>
                        <strong>
                          {historyProduct.name} ({historyProduct.sku})
                        </strong>
                        <p className="muted">
                          Tồn hiện tại: {historyProduct.on_hand}{" "}
                          {historyProduct.unit}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn secondary"
                        onClick={() => {
                          setHistoryProduct(null);
                          setStockHistory([]);
                        }}
                      >
                        Đóng
                      </button>
                    </div>

                    <div style={{ overflowX: "auto" }}>
                      <table className="table">
                        <thead>
                          <tr>
                            <th>Ngày giờ</th>
                            <th>Loại</th>
                            <th>Số lượng</th>
                            <th>Giá nhập</th>
                            <th>Tham chiếu</th>
                            <th>Ghi chú</th>
                          </tr>
                        </thead>
                        <tbody>
                          {stockHistory.map((m) => (
                            <tr key={m.id}>
                              <td>{formatDateTime(m.created_at || m.occurred_at)}</td>
                              <td>
                                {m.movement_type === "receipt"
                                  ? "Nhập kho"
                                  : m.movement_type === "sale"
                                    ? "Xuất bán"
                                    : m.movement_type === "customer_return"
                                      ? "Khách trả hàng"
                                      : m.movement_type === "damaged"
                                        ? "Hàng hỏng"
                                        : m.movement_type === "adjustment_in"
                                          ? "Điều chỉnh tăng"
                                          : m.movement_type ===
                                            "adjustment_out"
                                            ? "Điều chỉnh giảm"
                                            : m.movement_type}
                              </td>
                              <td>
                                {m.quantity} {historyProduct.unit}
                              </td>
                              <td>{money(m.unit_cost)}</td>
                              <td>{m.reference || "-"}</td>
                              <td>{m.note || "-"}</td>
                            </tr>
                          ))}
                          {!stockHistory.length && (
                            <tr>
                              <td colSpan={6}>
                                Chưa có lịch sử kho cho sản phẩm này.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        justifyContent: "flex-end",
                        marginTop: 16,
                      }}
                    >
                      <button
                        type="button"
                        className="btn secondary"
                        onClick={() => {
                          setHistoryProduct(null);
                          setStockHistory([]);
                        }}
                      >
                        Đóng lịch sử
                      </button>
                    </div>
                  </div>
                </div>
              )}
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
                      <td>{formatDateTime(x.occurred_at || x.created_at)}</td>
                      <td>
                        {members.find((m) => m.user_id === x.actor_id)
                          ?.display_name ||
                          x.actor_id ||
                          "Hệ thống"}
                      </td>
                      <td>{x.action}</td>
                      <td>{x.table_name}</td>
                      <td>{String(x.record_id).slice(0, 12)}</td>
                    </tr>
                  ))}
                  {!audit.length && (
                    <tr>
                      <td colSpan={5}>Chưa có hoạt động</td>
                    </tr>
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