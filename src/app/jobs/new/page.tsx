import { NewJobForm } from "@/components/new-job-form";
import { Shell } from "@/components/shell";

export const dynamic = "force-dynamic";

export default function NewJobPage() {
  return (
    <Shell>
      <NewJobForm />
    </Shell>
  );
}
