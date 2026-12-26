# Shop HC Online — triển khai Supabase + Vercel

## Phạm vi gói khởi đầu
- Đăng nhập thật bằng email/mật khẩu Supabase Auth (không có đăng ký công khai).
- Hai tài khoản được thêm vào cùng một `shop_id`; RLS cho phép cả hai cùng xem/sửa dữ liệu của shop.
- Bảng nghiệp vụ có RLS.
- Trigger PostgreSQL tự ghi INSERT/UPDATE/DELETE vào `audit_logs`; client không có quyền sửa/xóa audit log.
- Kho chứng từ private trong Supabase Storage.

> Đây là nền tảng MVP online có xác thực và dữ liệu dùng chung. Giao diện hiện triển khai đăng nhập, dashboard tổng quan, ghi dòng tiền và ghi nạp/chi Ads. Các màn hình CRUD đầy đủ cho đơn hàng, SKU, hoàn hàng, chứng từ và đối soát cần tiếp tục hoàn thiện trước khi dùng làm hệ thống vận hành chính thức.

## 1. Tạo Supabase
1. Vào https://supabase.com/dashboard và tạo project.
2. Mở SQL Editor, chạy toàn bộ `supabase/schema.sql`.
3. Trong Authentication → Providers, bật Email. Tắt public sign-ups sau khi tạo hai user, hoặc chỉ tạo user qua Dashboard → Authentication → Users → Add user.
4. Tạo hai user bằng email của hai người. Có thể bật yêu cầu xác nhận email.
5. Tạo shop và gán hai user vào cùng shop. Mở SQL Editor, thay hai UUID và tên rồi chạy:

```sql
insert into public.shops(name) values ('Shop HC') returning id;
```

Lấy `id` trả về ở trên, sau đó chạy:

```sql
insert into public.shop_members(shop_id,user_id,display_name) values
('SHOP_UUID','USER_UUID_1','Bạn'),
('SHOP_UUID','USER_UUID_2','Bạn đồng hành');
```

User UUID lấy tại Authentication → Users. Không gửi mật khẩu cho nhau; mỗi người tự đặt mật khẩu riêng.

## 2. Cấu hình local
1. Cài Node.js LTS và Git.
2. Giải nén source, mở terminal tại thư mục project:
```bash
npm install
cp .env.example .env.local
```
3. Điền Project URL và Publishable key trong Supabase → Project Settings → API Keys:
```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
```
4. Chạy:
```bash
npm run dev
```
Mở http://localhost:3000.

## 3. Deploy Vercel
1. Đẩy thư mục source lên GitHub repository riêng tư.
2. Vào https://vercel.com/new, import repository.
3. Thêm hai Environment Variables giống `.env.local` cho Production, Preview và Development.
4. Deploy. Mỗi lần push commit mới, Vercel tự build/deploy.
5. Trong Supabase → Authentication → URL Configuration, đặt Site URL là domain Vercel, ví dụ `https://shop-hc.vercel.app`; thêm domain preview nếu cần.

## 4. Bảo mật quan trọng
- Chỉ dùng publishable key trong `NEXT_PUBLIC_`. Không bao giờ đưa `service_role`/secret key vào frontend, GitHub hoặc file `.env.example`.
- RLS phải bật cho mọi bảng nghiệp vụ. Kiểm thử bằng cả hai user.
- Audit log ghi từ PostgreSQL trigger; không cung cấp quyền UPDATE/DELETE cho `authenticated`. Chủ project/database owner vẫn có thể thay đổi schema hoặc dữ liệu ở tầng quản trị — đây là audit log append-only ở mức ứng dụng, không phải kho lưu trữ WORM chống cả chủ cơ sở dữ liệu.
- Tạo backup Supabase định kỳ và kiểm thử khôi phục. Bản MVP không thay thế kế toán/phần mềm hóa đơn điện tử.
- Chứng từ tải vào bucket private; chỉ lấy signed URL ngắn hạn khi cần xem/tải.

## 5. Kiểm thử trước khi dùng thật
- User 1 và User 2 đều đăng nhập được.
- Cả hai cùng nhìn thấy một shop và dữ liệu giống nhau.
- User ngoài shop không đọc được dữ liệu hoặc tệp.
- Thêm/sửa/xóa một giao dịch tạo đúng audit log với `actor_id`.
- Thành viên không thể update/delete `audit_logs`.
- Đăng xuất và đăng nhập lại vẫn giữ dữ liệu trên server.
- Sao lưu và khôi phục được cơ sở dữ liệu/tệp.

## 6. Nhập dữ liệu từ file HTML cũ
Bản HTML cũ lưu trong localStorage của trình duyệt. Không tự động chuyển sang Supabase. Cần xuất dữ liệu từ giao diện cũ (JSON backup), đối chiếu rồi viết/import script mapping sang schema mới. Không xóa file cũ trước khi xác nhận số dư, đơn, tồn kho và chứng từ đã đối chiếu.
