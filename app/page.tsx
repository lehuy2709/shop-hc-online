
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import Dashboard from "@/components/dashboard";

export default async function Home() {
  const supabase = await createClient();

  // Kiểm tra đăng nhập
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    redirect("/login");
  }

  // Lấy thông tin thành viên và cửa hàng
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

  // Lấy dữ liệu dòng tiền
  const { data: cash, error: cashError } = await supabase
    .from("cash_transactions")
    .select("*")
    .eq("shop_id", shopId)
    .order("occurred_at", { ascending: false })
    .limit(8);

  // Lấy dữ liệu đơn hàng
  const { data: orders, error: ordersError } = await supabase
    .from("orders")
    .select("id,status,total_amount,order_code")
    .eq("shop_id", shopId);

  // Lấy dữ liệu quảng cáo
  const { data: ads, error: adsError } = await supabase
    .from("ad_transactions").select("*")
    .eq("shop_id", shopId);

  // Lấy dữ liệu kho hàng
  const { data: products, error: productsError } = await supabase
    .from("products").select("*")
    .eq("shop_id", shopId);

  // Lấy nhật ký hoạt động
  const { data: audit, error: auditError } = await supabase
    .from("audit_logs")
    .select("id,table_name,record_id,action,actor_id,occurred_at")
    .eq("shop_id", shopId)
    .order("occurred_at", { ascending: false })
    .limit(30);

  // Lấy danh sách thành viên
  const { data: members, error: membersError } = await supabase
    .from("shop_members")
    .select("user_id,display_name")
    .eq("shop_id", shopId);

  // Kiểm tra lỗi truy vấn dữ liệu
  const errors = [
    cashError,
    ordersError,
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

  // Hiển thị Dashboard
  return (
    <Dashboard
      email={user.email || ""}
      displayName={
        membership.display_name || user.email || "Thành viên"
      }
      cash={cash || []}
      orders={orders || []}
      ads={ads || []}
      products={products || []}
      audit={audit || []}
      members={members || []}
    />
  );
}
