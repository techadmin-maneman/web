// Every screen behind Today, loaded together (./SignedIn.tsx): a job once opened, with its plan, steps, camera and close-out;
// and the tabs, the guides, alerts, leave, payslips and what waits to be sent. One file, as the phone keeps them all and
// they compress together: the calendar's panels too, which only these open.

import "@maneman/ui/picker-panels";

export { CaptureScreen } from "./camera/CaptureScreen.tsx";
export { ClientHistoryScreen } from "./job/ClientHistoryScreen.tsx";
export { DoorScreen } from "./job/DoorScreen.tsx";
export { JobScreen } from "./job/JobScreen.tsx";
export { OptionsScreen } from "./job/OptionsScreen.tsx";
export { Checklist } from "./steps/Checklist.tsx";
export { CloseOut } from "./steps/CloseOut.tsx";
export { Consumables } from "./steps/Consumables.tsx";
export { Outcome } from "./steps/Outcome.tsx";
export { Piece } from "./steps/Piece.tsx";
export { Profile } from "./steps/Profile.tsx";
export { SignOff } from "./steps/SignOff.tsx";
export { PlanScreen } from "./visit/PlanScreen.tsx";
export { AlertsScreen } from "./alerts/AlertsScreen.tsx";
export { GuideScreen, GuidesScreen, GuideTaskScreen } from "./guides/GuidesScreen.tsx";
export { KitScreen } from "./kit/KitScreen.tsx";
export { RequestScreen } from "./kit/RequestScreen.tsx";
export { LeaveScreen } from "./me/LeaveScreen.tsx";
export { MeScreen } from "./me/MeScreen.tsx";
export { PayslipsScreen } from "./me/PayslipsScreen.tsx";
export { PreviewScreen } from "./schedule/PreviewScreen.tsx";
export { ScheduleScreen } from "./schedule/ScheduleScreen.tsx";
export { WaitingScreen } from "./waiting/WaitingScreen.tsx";
