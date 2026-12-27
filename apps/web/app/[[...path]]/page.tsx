import { WorkspaceApp } from "../../components/WorkspaceApp";
export default async function Page({
  params,
}: {
  params: Promise<{ path?: string[] }>;
}) {
  return <WorkspaceApp path={(await params).path || []} />;
}
