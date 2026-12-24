import { notFound } from "next/navigation";
import { isGameId } from "@/lib/games";
import { Sidebar } from "@/components/sidebar";

export default async function GameLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ game: string }>;
}) {
  const { game } = await params;
  if (!isGameId(game)) notFound();
  return (
    <div className="desktop:flex desktop:items-start">
      <Sidebar game={game} />
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}
