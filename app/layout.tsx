import type { Metadata, Viewport } from "next";
import SiteFooter from "./components/site-footer";
import SiteHeader from "./components/site-header";
import "leaflet/dist/leaflet.css";
import "../styles.css";
import "./bookloop.css";

export const metadata: Metadata = {
  title: { default: "Bookloop · Indie bookshops", template: "%s · Bookloop" },
  description: "Find independent bookstores and the people and places behind them.",
};

export const viewport: Viewport = { themeColor: "#fff9ee" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en">
    <body>
      <SiteHeader />
      <main>{children}</main>
      <SiteFooter />
    </body>
  </html>;
}
