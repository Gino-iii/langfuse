import { useRouter } from "next/router";

import { BestPracticesView } from "@/src/features/prompt-collection/components/BestPracticesView";

export default function BestPracticesPage() {
  const router = useRouter();
  const projectId = router.query.projectId as string | undefined;
  if (!projectId) return null;
  return <BestPracticesView projectId={projectId} />;
}
