import type { ReactNode } from "react";
import "./styles.css";
export const metadata = {
  title: "DPDP Shield",
  description: "Privacy operations workspace",
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
