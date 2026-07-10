import { useRouter } from "next/router";

import { AbExperimentLauncher } from "@/src/features/prompt-experiment/components/AbExperimentLauncher";

export default function PromptAbPage() {
  const router = useRouter();
  const projectId = router.query.projectId as string | undefined;
  if (!projectId) return null;
  return <AbExperimentLauncher projectId={projectId} />;
}
