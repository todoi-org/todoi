import { useNavigate } from "@tanstack/react-router";

import { useGroups } from "../data/queries";
import { EmptyState } from "../design/core/EmptyState";
import { homeProject } from "./projectNav";

/** A link that names no page of the app (/nope/nothing): the same state as a gone Project, one click from home. */
export function PageNotFound() {
  const navigate = useNavigate();
  const home = homeProject(useGroups().data);
  return (
    <div className="td-screen-canvas">
      <EmptyState icon="search-x" title="This page doesn't exist" hint="The link is incomplete or the page was moved." action={{ label: home ? `Go to ${home.name}` : "Go to Inbox", icon: "arrow-right", onClick: () => void navigate({ to: "/" }) }} />
    </div>
  );
}
