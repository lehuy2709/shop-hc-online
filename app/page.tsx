import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import Dashboard from "@/components/dashboard";

export default async function Home() {
  const supabase = await createClient();

  // 1. Kiểm tra đăng nhập
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    redirect("/login");
  }

  // 2. Lấy thông tin thành viên và cửa hàng
  const { data: membership, error: membershipError } = await supabase
    .from("shop_members")
    .select("shop_id, display_name")
    .eq("user_id", user.id)
    .maybeSingle();

  if (membershipError) {
    return (
      <main className="shell">
        <h1>SHOP HC ONLINE</h1>
        <div className="alert error">
          Không thể lấy thông tin cửa hàng: {membershipError.message}
        </div>
      </main>
    );
  }

  if (!membership) {
    return (
      <main className="shell">
        <h1>SHOP HC ONLINE</h1>
        <div className="alert">
          Tài khoản đã đăng nhập nhưng chưa được thêm vào cửa hàng.
          Chủ shop cần thêm tài khoản vào bảng shop_members.
        </div>
        <p>{user.email}</p>
      </main>
    );
  }

  const shopId = membership.shop_id;

  // 3. Lấy dữ liệu dòng tiền
  const { data: cash, error: cashError } = await supabase
    .from("cash_transactions")
    .select("*")
    .eq("shop_id", shopId)
    .order("occurred_at", { ascending: false })
    .limit(8);

  // 4. Lấy dữ liệu đơn hàng; ẩn các đơn đã đánh dấu xóa trên Pancake
  // Dữ liệu vẫn được giữ nguyên trong Supabase để tra cứu khi cần.
  const { data: orders, error: ordersError } = await supabase
    .from("orders")
    .select(`
      id,
      status,
      total_amount,
      order_code,
      created_at,
      cod_amount,
      pancake_system_id,
      pancake_status,
      pancake_status_name,
      pancake_page_id,
      pancake_updated_at,
      return_stock_confirmed_at,
      pancake_deleted_at
    `)
    .eq("shop_id", shopId)
    .is("pancake_deleted_at", null)
    .order("created_at", { ascending: false, nullsFirst: false });

  // 5. Lấy chi tiết sản phẩm trong đơn hàng
  const { data: orderItems, error: orderItemsError } = await supabase
    .from("order_items")
    .select(`
      id,
      order_id,
      product_id,
      product_name,
      quantity,
      unit_price,
      unit_cost,
      returned_quantity,
      cost_is_known,
      pancake_item_id
    `)
    .eq("shop_id", shopId);

  // 6. Lấy dữ liệu quảng cáo
  const { data: ads, error: adsError } = await supabase
    .from("ad_transactions")
    .select("*")
    .eq("shop_id", shopId);

  // 7. Lấy dữ liệu kho hàng
  const { data: products, error: productsError } = await supabase
    .from("products")
    .select("*")
    .eq("shop_id", shopId);

  // 8. Lấy nhật ký hoạt động
  const { data: audit, error: auditError } = await supabase
    .from("audit_logs")
    .select("id,table_name,record_id,action,actor_id,occurred_at")
    .eq("shop_id", shopId)
    .order("occurred_at", { ascending: false })
    .limit(30);

  // 9. Lấy danh sách thành viên
  const { data: members, error: membersError } = await supabase
    .from("shop_members")
    .select("user_id,display_name")
    .eq("shop_id", shopId);

  // 10. Kiểm tra lỗi truy vấn dữ liệu
  const errors = [
    cashError,
    ordersError,
    orderItemsError,
    adsError,
    productsError,
    auditError,
    membersError,
  ].filter(Boolean);

  if (errors.length > 0) {
    return (
      <main className="shell">
        <h1>SHOP HC ONLINE</h1>
        <div className="alert error">
          Không thể tải đầy đủ dữ liệu cửa hàng:
          <ul>
            {errors.map((error, index) => (
              <li key={index}>{error!.message}</li>
            ))}
          </ul>
        </div>
      </main>
    );
  }

  // 11. Hiển thị Dashboard
  return (
    <Dashboard
      email={user.email || ""}
      displayName={
        membership.display_name || user.email || "Thành viên"
      }
      cash={cash || []}
      orders={orders || []}
      orderItems={orderItems || []}
      ads={ads || []}
      products={products || []}
      audit={audit || []}
      members={members || []}
    />
  );
}
