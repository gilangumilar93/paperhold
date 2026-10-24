import { createFileRoute } from "@tanstack/react-router";
import { Playground } from "@/components/paperhold/playground";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return <Playground />;
}
