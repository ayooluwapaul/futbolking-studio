import { HomeDesk } from "@/components/home-desk";
import { Shell } from "@/components/shell";

export const dynamic = "force-dynamic";

export default function HomePage() {
  return (
    <Shell>
      <HomeDesk />
    </Shell>
  );
}
