// Absolute app links for Copy link actions and share dialogs.
import { projectPath } from "../../shared/projectLinks";
import { atBase } from "../basePath";

export const projectUrl = (project: { slug: string }, query = "") => window.location.origin + atBase(projectPath(project.slug, query));
