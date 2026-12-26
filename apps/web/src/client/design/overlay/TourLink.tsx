// TourLink — the quiet way into the welcome tour in a first, empty Project: one link-style button
// after "Add List", never a banner or a pop-up. The app decides when it shows (app/tour/FirstProjectTour.tsx).
// Spec: DESIGN.md › Welcome tour.
import { Icon } from "../core/Icon";
import "./TourLink.css";

export interface TourLinkProps {
  /** Start the tour */
  onStart: () => void;
}

export function TourLink({ onStart }: TourLinkProps) {
  return (
    <button type="button" className="td-tour-link" onClick={onStart}>
      <Icon name="play" size={14} />
      Take the 30-second tour
    </button>
  );
}
