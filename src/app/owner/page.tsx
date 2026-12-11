import OwnerClient from "./OwnerClient";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Ega paneli — eMaktab",
  robots: { index: false, follow: false },
};

export default function OwnerPage() {
  return <OwnerClient />;
}
