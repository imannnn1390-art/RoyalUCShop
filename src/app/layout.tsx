import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "UC LAND | فروش یوسی پابجی",
  description: "فروشگاه نمایشی خرید یوسی پابجی موبایل",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fa" dir="rtl">
      <body>{children}</body>
    </html>
  );
}
