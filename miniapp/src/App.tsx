import { lazy, Suspense } from "preact/compat";
import { useEffect, useLayoutEffect } from "preact/hooks";
import { animateScreen } from "./motion/screen";
import { TabBar } from "./components/TabBar";
import { Toast } from "./components/Toast";
import { current, dayDate, dayMode, period, sheet, tab } from "./lib/router";
import { resource } from "./lib/store";
import type { DayView, Me } from "./lib/types";
import { ClaudeReviewScreen, ClaudeScreen, ClaudeTokenScreen } from "./screens/Claude";
import { DataScreen } from "./screens/Data";
import { HabitDetail, TaskDetail } from "./screens/Detail";
import { Onboarding } from "./screens/Onboarding";
import { PlanScreen } from "./screens/Plan";
import { AboutScreen, ProfileScreen } from "./screens/Profile";
import { ResultsHabits, ResultsScreen, ResultsSleep, ResultsTasks } from "./screens/Results";
import { TodayScreen } from "./screens/Today";
import { AddSheet } from "./sheets/AddSheet";

// The add form must mount in the tap handler to open the keyboard on iOS.
// Other sheets can wait for their own chunk.
const Sheets = lazy(() => import("./sheets"));

export function App() {
  const me = resource<Me>("/me").value.data;
  const scr = current.value;
  const activeSheet = sheet.value;
  const screenKey = `${tab.value}|${scr?.name ?? ""}|${scr?.params?.id ?? ""}|${dayDate.value ?? ""}|${dayMode.value}|${period.value}|${me?.onboarded}`;
  // Start the entrance before the new screen is painted.
  useLayoutEffect(() => {
    animateScreen();
  }, [screenKey]);
  // The sheets live in their own chunk. Fetch it while the app is idle, so the first tap on
  // energy or sleep opens the drawer at once instead of waiting for the download.
  useEffect(() => {
    const t = window.setTimeout(() => void import("./sheets"), 1200);
    return () => window.clearTimeout(t);
  }, []);

  if (me && !me.onboarded) {
    return (
      <>
        <Onboarding />
        <Toast />
      </>
    );
  }

  let body;
  if (scr) {
    const id = scr.params?.id ?? "";
    body =
      scr.name === "task" ? <TaskDetail id={id} /> :
      scr.name === "habit" ? <HabitDetail id={id} /> :
      scr.name === "profile" ? <ProfileScreen /> :
      scr.name === "data" ? <DataScreen /> :
      scr.name === "about" ? <AboutScreen /> :
      scr.name === "claude" ? <ClaudeScreen /> :
      scr.name === "claude-token" ? <ClaudeTokenScreen /> :
      scr.name === "review" ? <ClaudeReviewScreen id={id} /> :
      scr.name === "res-habits" ? <ResultsHabits /> :
      scr.name === "res-tasks" ? <ResultsTasks /> :
      <ResultsSleep />;
  } else {
    body = tab.value === "today" ? <TodayScreen /> : tab.value === "plan" ? <PlanScreen /> : <ResultsScreen />;
  }

  // «Добавь первое дело»: on the first, still empty «Сегодня».
  const day = resource<DayView>("/views/day").value.data;
  const hint = !scr && tab.value === "today" && !dayDate.value && !!day && day.habits.length === 0 && day.tasks.length === 0;

  return (
    <>
      {body}
      <TabBar hint={hint} />
      {activeSheet?.kind === "add" ? (
        <AddSheet
          key={JSON.stringify(activeSheet.props)}
          habitId={activeSheet.props.habitId}
          field={activeSheet.props.field}
        />
      ) : activeSheet && (
        <Suspense fallback={null}>
          <Sheets />
        </Suspense>
      )}
      <Toast />
    </>
  );
}
