import "./globals.css";
import type { Metadata } from "next";
export const metadata: Metadata = { title: "Shop HC Online", description: "Quản lý tài chính, kho hàng, đơn hàng và chứng từ Shop HC" };
export default function RootLayout({ children }: Readonly<{children: React.ReactNode}>) {
  return <html lang="vi"><body>{children}</body></html>;
}
