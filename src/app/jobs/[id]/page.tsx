import { JobDesk } from "@/components/job-desk";
import { Shell } from "@/components/shell";

export const dynamic = "force-dynamic";

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Shell>
      <JobDesk id={id} />
    </Shell>
  );
}
