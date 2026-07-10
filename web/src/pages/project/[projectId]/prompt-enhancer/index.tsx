import { useRouter } from "next/router";

import { PromptEnhancer } from "@/src/features/prompt-enhancer/components/PromptEnhancer";

export default function PromptEnhancerPage() {
  const router = useRouter();
  const projectId = router.query.projectId as string | undefined;
  if (!projectId) return null;
  return <PromptEnhancer projectId={projectId} />;
}
