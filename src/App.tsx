import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowLeft,
  Bell,
  CalendarDays,
  Check,
  ChevronRight,
  Clock3,
  Flame,
  History,
  Mic,
  Plus,
  Settings,
  Shield,
  Sparkles,
  Timer,
  Trash2,
  VolumeX,
  X,
} from "lucide-react";
import type { NormalizedLandmark, PoseLandmarker } from "@mediapipe/tasks-vision";
import { analyzePose, getPoseLandmarker, type PoseResult } from "./pose";
import {
  currentStreak,
  loadPreferences,
  loadSchedules,
  loadWorkouts,
  savePreferences,
  saveSchedules,
  saveWorkouts,
  type Preferences,
  type Schedule,
  type Workout,
} from "./storage";

type Screen = "home" | "workout" | "history" | "settings";
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const weekdayNumbers = [1, 2, 3, 4, 5, 6, 0];

function defaultSchedule(): Schedule {
  return {
    id: crypto.randomUUID(),
    days: [1, 2, 3, 4, 5],
    time: "18:30",
    seconds: 40,
    sets: 3,
    restSeconds: 20,
    enabled: true,
  };
}

function formatTime(seconds: number) {
  const mins = Math.floor(seconds / 60);
  return `${mins}:${String(seconds % 60).padStart(2, "0")}`;
}

function startupErrorMessage(error: unknown, step: "camera" | "preview" | "pose") {
  const detail = error instanceof Error
    ? `${error.name}: ${error.message}`
    : typeof error === "string"
      ? error
      : (() => {
          try {
            return JSON.stringify(error) ?? String(error);
          } catch {
            return String(error);
          }
        })();
  const name = error && typeof error === "object" && "name" in error
    ? String(error.name)
    : "";

  if (step === "camera" && name === "NotAllowedError") {
    const help = window.location.protocol === "file:"
      ? "Enable Camera access and Let desktop apps access your camera in Windows Settings > Privacy & security > Camera."
      : "Allow camera access for this site in your browser settings.";
    return `Camera permission was denied. ${help} (${detail})`;
  }
  if (step === "camera" && name === "NotFoundError") {
    return `No camera was found. Connect or enable a camera, then retry. (${detail})`;
  }
  if (step === "camera" && name === "NotReadableError") {
    return `The camera is busy or unavailable. Close other apps using it, then retry. (${detail})`;
  }
  if (step === "pose") {
    return `The pose tracker could not load. Check your internet connection and retry. (${detail})`;
  }
  if (step === "preview") {
    return `The camera opened, but its preview could not start. Retry or check camera permissions. (${detail})`;
  }
  return `Camera setup failed. Check camera permissions and device availability, then retry. (${detail})`;
}

function notify(title: string, body: string) {
  if (Notification.permission === "granted") {
    const options = {
        body,
        icon: new URL("./icon.svg", window.location.href).href,
        data: { url: "/?start=1" },
        actions: [{ action: "open", title: "Start plank" }],
    };
    if ("serviceWorker" in navigator && window.location.protocol.startsWith("http")) {
        void navigator.serviceWorker.ready.then((registration) => registration.showNotification(title, options));
    } else {
        new Notification(title, options);
    }
  }
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("home");
  const [schedules, setSchedules] = useState(loadSchedules);
  const [workouts, setWorkouts] = useState(loadWorkouts);
  const [preferences, setPreferences] = useState(loadPreferences);
  const [activeSchedule, setActiveSchedule] = useState<Schedule | null>(null);
  const streak = useMemo(() => currentStreak(workouts, preferences.freezeDays), [workouts, preferences.freezeDays]);
  const longestStreak = useMemo(() => {
    const days = new Set(workouts.map((workout) => workout.date.slice(0, 10)));
    let best = 0;
    let run = 0;
    let previous: Date | null = null;
    [...days].sort().forEach((value) => {
      const date = new Date(`${value}T00:00:00`);
      if (previous && (date.getTime() - previous.getTime()) / 86_400_000 === 1) run += 1;
      else run = 1;
      best = Math.max(best, run);
      previous = date;
    });
    return best;
  }, [workouts]);

  useEffect(() => saveSchedules(schedules), [schedules]);
  useEffect(() => saveWorkouts(workouts), [workouts]);
  useEffect(() => savePreferences(preferences), [preferences]);

  useEffect(() => {
    if (!preferences.notifications || !("Notification" in window) || Notification.permission !== "granted") return;
    const timeouts: number[] = [];
    const hardcoreIntervals: number[] = [];
    const check = () => {
      const now = new Date();
      const today = now.getDay();
      const current = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      schedules.filter((item) => item.enabled && item.days.includes(today) && item.time <= current)
        .forEach((item) => {
          const key = `plankly.notified.${now.toDateString()}.${item.id}`;
          if (!sessionStorage.getItem(key)) {
            sessionStorage.setItem(key, "1");
            notify("Your plank is waiting", `${item.sets} sets · ${item.seconds}s each`);
            timeouts.push(window.setTimeout(() => {
              const started = sessionStorage.getItem(`plankly.started.${key}`);
              if (!started) notify("A gentle reminder", "Your plank session is ready when you are.");
            }, preferences.overdueMinutes * 60_000));
            if (preferences.hardcore) {
              const doneKey = `plankly.hardcore-done.${now.toDateString()}.${item.id}`;
              hardcoreIntervals.push(window.setInterval(() => {
                if (sessionStorage.getItem(doneKey)) return;
                notify("Hardcore reminder", "Enter a valid plank for 15 seconds to complete your session.");
              }, 5 * 60_000));
            }
          }
        });
    };
    check();
    const interval = window.setInterval(check, 15_000);
    return () => {
      window.clearInterval(interval);
      timeouts.forEach(window.clearTimeout);
      hardcoreIntervals.forEach(window.clearInterval);
    };
  }, [preferences.hardcore, preferences.notifications, preferences.overdueMinutes, schedules]);

  const updatePreference = <K extends keyof Preferences>(key: K, value: Preferences[K]) =>
    setPreferences((current) => ({ ...current, [key]: value }));

  const startWorkout = (schedule?: Schedule) => {
    const key = `plankly.notified.${new Date().toDateString()}.${schedule?.id ?? "free"}`;
    sessionStorage.setItem(`plankly.started.${key}`, "1");
    setActiveSchedule(
      schedule ?? {
        ...defaultSchedule(),
        days: [],
        seconds: recommendedSeconds(workouts, preferences.progressive),
      },
    );
    setScreen("workout");
  };

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("start") !== "1") return;
    window.history.replaceState({}, "", window.location.pathname);
    startWorkout();
  }, []);

  const handleSaveWorkout = (workout: Workout) => {
    setWorkouts((current) => [workout, ...current]);
    setScreen("home");
  };

  return (
    <main className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={() => setScreen("home")} aria-label="Go to home">
          <span className="brand-mark"><Activity size={19} /></span>
          <span>plankly<span className="brand-dot">.</span></span>
        </button>
        <span className="date-label">{new Intl.DateTimeFormat("en", { weekday: "long", month: "short", day: "numeric" }).format(new Date())}</span>
        <button className="icon-button" aria-label="Settings" onClick={() => setScreen("settings")}><Settings size={19} /></button>
      </header>

      {screen === "home" && (
        <Home
          schedules={schedules}
          workouts={workouts}
          streak={streak}
          longestStreak={longestStreak}
          preferences={preferences}
          onStart={startWorkout}
          onNavigate={setScreen}
          onSchedules={setSchedules}
        />
      )}
      {screen === "workout" && activeSchedule && (
        <WorkoutView
          schedule={activeSchedule}
          preferences={preferences}
          onBack={() => setScreen("home")}
          onSave={handleSaveWorkout}
          onVoiceChange={(enabled) => updatePreference("voice", enabled)}
        />
      )}
      {screen === "history" && <HistoryView workouts={workouts} onBack={() => setScreen("home")} />}
      {screen === "settings" && (
        <SettingsView
          preferences={preferences}
          onChange={updatePreference}
          onBack={() => setScreen("home")}
        />
      )}
      <nav className="bottom-nav" aria-label="Main navigation">
        <button className={screen === "home" || screen === "workout" ? "selected" : ""} onClick={() => setScreen("home")}><Activity size={18} /><span>Today</span></button>
        <button className={screen === "history" ? "selected" : ""} onClick={() => setScreen("history")}><History size={18} /><span>History</span></button>
        <button className={screen === "settings" ? "selected" : ""} onClick={() => setScreen("settings")}><Settings size={18} /><span>Settings</span></button>
      </nav>
    </main>
  );
}

function recommendedSeconds(workouts: Workout[], progressive: boolean) {
  if (!progressive || workouts.length < 3) return 40;
  const lastThree = workouts.slice(0, 3);
  if (lastThree.every((workout) => workout.formScore >= 85)) {
    return Math.min(180, Math.max(...lastThree.map((workout) => Math.round(workout.validSeconds / Math.max(1, workout.sets.length)))) + 5);
  }
  return 40;
}

function Home(props: {
  schedules: Schedule[];
  workouts: Workout[];
  streak: number;
  longestStreak: number;
  preferences: Preferences;
  onStart: (schedule?: Schedule) => void;
  onNavigate: (screen: Screen) => void;
  onSchedules: (schedules: Schedule[]) => void;
}) {
  const today = new Date().getDay();
  const todaySchedule = props.schedules.find((schedule) => schedule.enabled && schedule.days.includes(today));
  const latest = props.workouts[0];
  const [showEditor, setShowEditor] = useState(false);
  const suggested = recommendedSeconds(props.workouts, props.preferences.progressive);

  return (
    <section className="page home-page">
      <div className="welcome-row">
        <div>
          <p className="eyebrow">YOUR DAILY PRACTICE</p>
          <h1>A little stronger,<br /><em>every day.</em></h1>
        </div>
        <div className="streak-badge"><Flame size={18} fill="currentColor" /><strong>{props.streak}</strong><span>day streak</span></div>
      </div>
      <div className="hero-card">
        <div className="hero-copy">
          <span className="chip"><Sparkles size={13} /> {todaySchedule ? "TODAY'S PLAN" : "YOUR NEXT HOLD"}</span>
          <h2>{todaySchedule ? `${todaySchedule.sets} steady sets` : "Find your steady"}</h2>
          <p>{todaySchedule ? `${todaySchedule.seconds}s hold · ${todaySchedule.restSeconds}s rest` : `${suggested} seconds · at your own pace`}</p>
          <button className="primary-button" onClick={() => props.onStart(todaySchedule)}>
            Begin session <ChevronRight size={17} />
          </button>
        </div>
        <div className="hero-art" aria-hidden="true"><div className="sun" /><div className="art-line" /><div className="art-dot" /></div>
      </div>
      <div className="stats-grid">
        <div className="stat-card"><span className="stat-icon olive"><Flame size={17} /></span><strong>{props.streak}<small> days</small></strong><span>Current streak</span></div>
        <div className="stat-card"><span className="stat-icon peach"><Shield size={17} /></span><strong>{props.longestStreak}<small> days</small></strong><span>Personal best</span></div>
        <div className="stat-card"><span className="stat-icon lavender"><Timer size={17} /></span><strong>{props.workouts.reduce((sum, item) => sum + item.validSeconds, 0)}<small> sec</small></strong><span>Total hold time</span></div>
      </div>
      {props.preferences.progressive && (
        <div className="suggestion"><Sparkles size={17} /><span><b>Small steps add up.</b> Your next suggested hold is {suggested} seconds.</span></div>
      )}
      <div className="section-heading">
        <div><p className="eyebrow">MAKE IT A RITUAL</p><h3>Your schedule</h3></div>
        <button className="text-button" onClick={() => setShowEditor(true)}><Plus size={16} /> Add</button>
      </div>
      {props.schedules.length === 0 ? (
        <button className="empty-schedule" onClick={() => setShowEditor(true)}><CalendarDays size={20} /><span><b>Set a gentle reminder</b><small>Choose the days and time that work for you.</small></span><ChevronRight size={18} /></button>
      ) : (
        <div className="schedule-list">
          {props.schedules.map((schedule) => <ScheduleCard key={schedule.id} schedule={schedule} onChange={(updated) => props.onSchedules(props.schedules.map((item) => item.id === updated.id ? updated : item))} onDelete={() => props.onSchedules(props.schedules.filter((item) => item.id !== schedule.id))} />)}
        </div>
      )}
      {latest && (
        <button className="last-session" onClick={() => props.onNavigate("history")}>
          <span className="last-icon"><Check size={17} /></span><span><b>Last session · {new Date(latest.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</b><small>{latest.validSeconds}s total · {latest.formScore}% form score</small></span><ChevronRight size={17} />
        </button>
      )}
      {showEditor && <ScheduleEditor onClose={() => setShowEditor(false)} onSave={(schedule) => { props.onSchedules([...props.schedules, schedule]); setShowEditor(false); }} />}
    </section>
  );
}

function ScheduleCard({ schedule, onChange, onDelete }: { schedule: Schedule; onChange: (value: Schedule) => void; onDelete: () => void }) {
  const [editing, setEditing] = useState(false);
  return (
    <div className={`schedule-card ${schedule.enabled ? "" : "disabled"}`}>
      <div className="schedule-info">
        <span className="schedule-time"><Clock3 size={15} />{schedule.time}</span>
        <span className="schedule-days">{weekdays.filter((_, index) => schedule.days.includes(weekdayNumbers[index])).join(" · ") || "No days selected"}</span>
        <small>{schedule.sets} sets · {schedule.seconds}s each · {schedule.restSeconds}s rest</small>
      </div>
      <div className="schedule-actions">
        <button className={`switch ${schedule.enabled ? "on" : ""}`} onClick={() => onChange({ ...schedule, enabled: !schedule.enabled })} aria-label="Toggle schedule"><span /></button>
        <button className="subtle-icon" aria-label="Edit schedule" onClick={() => setEditing(true)}><Settings size={16} /></button>
      </div>
      {editing && <ScheduleEditor schedule={schedule} onClose={() => setEditing(false)} onSave={(value) => { onChange(value); setEditing(false); }} onDelete={() => { onDelete(); setEditing(false); }} />}
    </div>
  );
}

function ScheduleEditor({ schedule, onClose, onSave, onDelete }: { schedule?: Schedule; onClose: () => void; onSave: (value: Schedule) => void; onDelete?: () => void }) {
  const [value, setValue] = useState<Schedule>(schedule ?? defaultSchedule());
  const toggleDay = (day: number) => setValue((current) => ({ ...current, days: current.days.includes(day) ? current.days.filter((item) => item !== day) : [...current.days, day] }));
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <form className="modal-card" onSubmit={(event) => { event.preventDefault(); onSave(value); }}>
        <div className="modal-head"><div><p className="eyebrow">YOUR ROUTINE</p><h3>{schedule ? "Edit schedule" : "New schedule"}</h3></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close"><X size={19} /></button></div>
        <label className="field-label">Workout days</label>
        <div className="day-picker">{weekdays.map((day, index) => <button type="button" key={day} className={value.days.includes(weekdayNumbers[index]) ? "active" : ""} onClick={() => toggleDay(weekdayNumbers[index])}>{day[0]}</button>)}</div>
        <div className="field-grid">
          <label className="field-label">Time<input type="time" value={value.time} onChange={(event) => setValue({ ...value, time: event.target.value })} /></label>
          <label className="field-label">Hold (sec)<input type="number" min="5" max="600" value={value.seconds} onChange={(event) => setValue({ ...value, seconds: Number(event.target.value) })} /></label>
          <label className="field-label">Sets<input type="number" min="1" max="10" value={value.sets} onChange={(event) => setValue({ ...value, sets: Number(event.target.value) })} /></label>
          <label className="field-label">Rest (sec)<input type="number" min="0" max="300" value={value.restSeconds} onChange={(event) => setValue({ ...value, restSeconds: Number(event.target.value) })} /></label>
        </div>
        <div className="modal-actions">{onDelete && <button type="button" className="danger-button" onClick={onDelete}><Trash2 size={15} /> Delete</button>}<button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button">Save schedule</button></div>
      </form>
    </div>
  );
}

function WorkoutView({ schedule, preferences, onBack, onSave, onVoiceChange }: { schedule: Schedule; preferences: Preferences; onBack: () => void; onSave: (workout: Workout) => void; onVoiceChange: (enabled: boolean) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const landmarkerRef = useRef<PoseLandmarker | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationRef = useRef<number | null>(null);
  const goodSinceRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);
  const samplesRef = useRef<number[]>([]);
  const validMillisecondsRef = useRef(0);
  const formMillisecondsRef = useRef(0);
  const lastGoodFrameRef = useRef<number | null>(null);
  const poseGoodRef = useRef(false);
  const attemptMillisecondsRef = useRef(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("Setting up your camera…");
  const [pose, setPose] = useState<PoseResult>({ angle: null, landmarks: null, good: false, error: null });
  const [smoothAngle, setSmoothAngle] = useState<number | null>(null);
  const [phase, setPhase] = useState<"waiting" | "hold" | "rest" | "done">("waiting");
  const [setIndex, setSetIndex] = useState(0);
  const [holdSeconds, setHoldSeconds] = useState(0);
  const [restSeconds, setRestSeconds] = useState(0);
  const [goodSeconds, setGoodSeconds] = useState(0);
  const [formScore, setFormScore] = useState(0);
  const [setResults, setSetResults] = useState<number[]>([]);
  const errorSinceRef = useRef<number | null>(null);
  const errorCueRef = useRef(false);
  const [muted, setMuted] = useState(!preferences.voice);
  const [cameraError, setCameraError] = useState("");
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function setup() {
      let step: "camera" | "preview" | "pose" = "camera";
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error(
            `Camera API unavailable for ${window.location.protocol} (secure context: ${window.isSecureContext}).`,
          );
        }
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        if (cancelled) { stream.getTracks().forEach((track) => track.stop()); return; }
        streamRef.current = stream;
        step = "preview";
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        step = "pose";
        const landmarker = await getPoseLandmarker();
        if (cancelled) return;
        landmarkerRef.current = landmarker;
        setStatus("ready");
        setMessage("Position your camera at floor level, side-on to your body.");
      } catch (error) {
        if (cancelled) return;
        console.error(`Plankly ${step} startup failed`, error);
        const text = startupErrorMessage(error, step);
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        if (videoRef.current) videoRef.current.srcObject = null;
        setCameraError(text);
        setStatus("error");
        setMessage(text);
      }
    }
    void setup();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
    };
  }, [retryCount]);

  const speak = useCallback((text: string) => {
    if (muted || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.95;
    window.speechSynthesis.speak(utterance);
  }, [muted]);

  useEffect(() => {
    if (status !== "ready") return;
    let disposed = false;
    const loop = (now: number) => {
      if (disposed) return;
      const video = videoRef.current;
      const landmarker = landmarkerRef.current;
      if (video && landmarker && video.readyState >= 2 && now - lastFrameRef.current > 55) {
        lastFrameRef.current = now;
        try {
          const result = analyzePose(landmarker.detectForVideo(video, now).landmarks ?? []);
          if (result.angle !== null && result.error !== "visibility") {
            samplesRef.current = [...samplesRef.current.slice(-7), result.angle];
            const average = samplesRef.current.reduce((sum, angle) => sum + angle, 0) / samplesRef.current.length;
            setSmoothAngle(average);
            result.good = average >= 160 && average <= 180;
            result.error = result.good ? null : average < 145 ? "high" : "sag";
          }
          setPose(result);
          const canvas = canvasRef.current;
          if (canvas && video.videoWidth && video.videoHeight) {
            if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth;
            if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight;
          }
          drawSkeleton(canvasRef.current, result.landmarks, result.good);
          if (result.good) {
            goodSinceRef.current ??= now;
            lastGoodFrameRef.current = now;
            poseGoodRef.current = true;
            errorSinceRef.current = null;
            errorCueRef.current = false;
            if (phase === "waiting" && now - goodSinceRef.current >= 1500) {
              setPhase("hold");
              setMessage("Beautiful alignment. Stay steady.");
              speak("Good form. Hold steady.");
            }
          } else {
            goodSinceRef.current = null;
            poseGoodRef.current = false;
            errorSinceRef.current ??= now;
            if (now - errorSinceRef.current >= 1500 && !errorCueRef.current && result.error !== "visibility") {
              const cue = result.error === "high" ? "Lower your hips slightly." : "Engage your core and lift your hips.";
              setMessage(cue);
              speak(cue);
              errorCueRef.current = true;
            }
            if (phase === "hold") {
              if (lastGoodFrameRef.current !== null && now - lastGoodFrameRef.current > 400) {
                setPhase("waiting");
                setMessage("Take a moment to reset your position.");
              }
            }
          }
        } catch (error) {
          console.error("Pose frame could not be processed", error);
        }
      }
      animationRef.current = requestAnimationFrame(loop);
    };
    animationRef.current = requestAnimationFrame(loop);
    return () => { disposed = true; if (animationRef.current !== null) cancelAnimationFrame(animationRef.current); };
  }, [phase, speak, status]);

  useEffect(() => {
    if (phase !== "hold" && phase !== "rest") return;
    let previous = performance.now();
    const interval = window.setInterval(() => {
      const now = performance.now();
      const delta = Math.min(300, now - previous);
      previous = now;
      if (phase === "hold") {
        attemptMillisecondsRef.current += delta;
        if (poseGoodRef.current && lastGoodFrameRef.current !== null && now - lastGoodFrameRef.current < 150) {
          validMillisecondsRef.current += delta;
          formMillisecondsRef.current += delta;
          setGoodSeconds(Math.floor(validMillisecondsRef.current / 1000));
          const score = Math.round((formMillisecondsRef.current / Math.max(1, attemptMillisecondsRef.current)) * 100);
          setFormScore(score);
          if (validMillisecondsRef.current >= 15_000) {
            sessionStorage.setItem(`plankly.hardcore-done.${new Date().toDateString()}.${schedule.id}`, "1");
          }
          setHoldSeconds((value) => {
            const next = value + delta / 1000;
            if (Math.floor(next) > Math.floor(value) && schedule.seconds - Math.floor(next) === 10) speak("10 seconds left.");
            if (next >= schedule.seconds) {
              const nextResults = [...setResults, schedule.seconds];
              setSetResults(nextResults);
              if (setIndex + 1 >= schedule.sets) {
                setPhase("done");
                setMessage("Session complete. You showed up for yourself.");
                speak("Wonderful work. Your session is complete.");
              } else {
                setPhase("rest");
                setRestSeconds(schedule.restSeconds);
                setMessage("Set complete. Take a breath.");
                speak("Set complete. Take a rest.");
              }
              return schedule.seconds;
            }
            return next;
          });
        }
      } else {
        setRestSeconds((value) => {
          if (value <= delta / 1000) {
            setSetIndex((index) => index + 1);
            setHoldSeconds(0);
            setPhase("waiting");
            setMessage("Ready for the next hold.");
            speak("Ready for your next hold.");
            return 0;
          }
          return value - delta / 1000;
        });
      }
    }, 100);
    return () => window.clearInterval(interval);
  }, [phase, schedule.id, schedule.restSeconds, schedule.seconds, schedule.sets, setIndex, setResults, speak]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "hidden" && phase === "hold") {
        setPhase("waiting");
        setMessage("Paused while you were away. Return to your mat when ready.");
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [phase]);

  const finish = () => {
    const completedSets = setResults.length ? setResults : [Math.floor(validMillisecondsRef.current / 1000)];
    onSave({
      id: crypto.randomUUID(),
      date: new Date().toISOString(),
      validSeconds: Math.floor(validMillisecondsRef.current / 1000),
      formScore: Math.max(0, Math.min(100, formScore)),
      sets: completedSets,
    });
  };

  const overlayTone = pose.good ? "good" : pose.error === "high" || pose.error === "sag" ? "warning" : "";
  const banner = phase === "done" ? "Session complete" : phase === "hold" ? "Holding steady" : phase === "rest" ? "Rest & reset" : pose.error === "high" ? "Lift your hips slightly" : pose.error === "sag" ? "Engage your core" : "Find your plank";

  return (
    <section className="page workout-page">
      <div className="workout-top"><button className="back-button" onClick={onBack}><ArrowLeft size={18} /> Back</button><span className="workout-count">SET {Math.min(setIndex + 1, schedule.sets)} <span>/ {schedule.sets}</span></span><button className="voice-toggle" onClick={() => { const next = !muted; setMuted(next); onVoiceChange(!next); if (next) window.speechSynthesis?.cancel(); }} aria-label={muted ? "Turn voice on" : "Mute voice"}>{muted ? <VolumeX size={18} /> : <Mic size={18} />}</button></div>
      <h1 className="workout-title">Find your <em>steady.</em></h1>
      <div className={`camera-frame ${overlayTone}`}>
        <video ref={videoRef} className="camera-video" playsInline muted />
        <canvas ref={canvasRef} className="pose-canvas" width="1280" height="720" />
        {status !== "ready" && <div className="camera-placeholder"><div className="camera-loader">{status === "error" ? <X size={23} /> : <Activity size={25} />}</div><b>{status === "error" ? "Camera unavailable" : "Getting things ready"}</b><span>{message}</span>{status === "error" && <><button className="secondary-button" onClick={() => { setCameraError(""); setMessage("Retrying camera and pose setup…"); setStatus("loading"); setRetryCount((count) => count + 1); }}>Try again</button><button className="secondary-button" onClick={onBack}>Return home</button></>}</div>}
        {status === "ready" && <div className={`form-banner ${overlayTone}`}><span className="banner-dot" />{banner}</div>}
        {status === "ready" && pose.angle !== null && <span className="angle-label">{Math.round(smoothAngle ?? pose.angle)}°</span>}
        {phase === "done" && <div className="complete-overlay"><span><Check size={25} /></span><b>You did it.</b><small>A strong moment, well spent.</small></div>}
      </div>
      {cameraError && <p className="permission-note">{cameraError}</p>}
      <p className="camera-hint"><span className="hint-dot" />Body frame · S shoulder · H hip · K knee · side-on view</p>
      <div className="timer-panel">
        <div className="timer-primary"><span>{phase === "rest" ? "REST" : phase === "waiting" ? "VALID HOLD" : "HOLD TIME"}</span><strong>{formatTime(phase === "rest" ? Math.ceil(restSeconds) : phase === "waiting" ? goodSeconds : Math.floor(holdSeconds))}</strong></div>
        <div className="timer-divider" />
        <div className="timer-secondary"><span>FORM SCORE</span><strong>{formScore}<small>%</small></strong></div>
      </div>
      <div className="workout-message"><span className={pose.good ? "pulse-good" : ""}><Activity size={16} /></span>{message}</div>
      <div className="workout-bottom"><div><span className="eyebrow">TODAY'S PLAN</span><b>{schedule.sets} × {schedule.seconds}s <i>·</i> {schedule.restSeconds}s rest</b></div><button className={phase === "done" ? "primary-button" : "secondary-button"} onClick={phase === "done" ? finish : onBack}>{phase === "done" ? "Save session" : "End session"} {phase === "done" ? <Check size={16} /> : null}</button></div>
      <p className="safety-note">Stop if you feel pain or dizziness. Keep breathing naturally.</p>
    </section>
  );
}

function drawSkeleton(canvas: HTMLCanvasElement | null, landmarks: NormalizedLandmark[] | null, good: boolean) {
  if (!canvas) return;
  const context = canvas.getContext("2d");
  if (!context) return;
  context.clearRect(0, 0, canvas.width, canvas.height);
  if (!landmarks) return;
  const visibilityThreshold = 0.45;
  const candidates = [
    { shoulder: 11, elbow: 13, wrist: 15, hip: 23, knee: 25, ankle: 27, foot: 31 },
    { shoulder: 12, elbow: 14, wrist: 16, hip: 24, knee: 26, ankle: 28, foot: 32 },
  ];
  const side = candidates.reduce((best, current) => {
    const score = (candidate: typeof current) =>
      [candidate.shoulder, candidate.elbow, candidate.hip, candidate.knee, candidate.ankle]
        .reduce((sum, index) => sum + (landmarks[index]?.visibility ?? 0), 0);
    return score(current) > score(best) ? current : best;
  }, candidates[0]);
  const visible = (index: number) => {
    const point = landmarks[index];
    return point && (point.visibility ?? 0) >= visibilityThreshold ? point : null;
  };
  const point = (index: number) => {
    const landmark = landmarks[index];
    return landmark ? { x: landmark.x * canvas.width, y: landmark.y * canvas.height } : null;
  };
  const framePoints = [
    side.shoulder,
    side.elbow,
    side.wrist,
    side.hip,
    side.knee,
    side.ankle,
    side.foot,
  ].flatMap((index) => {
    const landmark = visible(index);
    return landmark ? [{ x: landmark.x * canvas.width, y: landmark.y * canvas.height }] : [];
  });
  if (framePoints.length < 3) return;

  const color = good ? "#8bb286" : "#e4a77b";
  const xs = framePoints.map((item) => item.x);
  const ys = framePoints.map((item) => item.y);
  const margin = Math.max(20, Math.min(canvas.width, canvas.height) * 0.045);
  const left = Math.max(8, Math.min(...xs) - margin);
  const top = Math.max(8, Math.min(...ys) - margin);
  const right = Math.min(canvas.width - 8, Math.max(...xs) + margin);
  const bottom = Math.min(canvas.height - 8, Math.max(...ys) + margin);

  context.fillStyle = good ? "rgba(139, 178, 134, 0.06)" : "rgba(228, 167, 123, 0.06)";
  context.fillRect(left, top, right - left, bottom - top);
  context.strokeStyle = color;
  context.lineWidth = 3;
  context.setLineDash([10, 8]);
  context.strokeRect(left, top, right - left, bottom - top);
  context.setLineDash([]);

  context.lineWidth = 5;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.strokeStyle = color;
  [
    [side.shoulder, side.elbow],
    [side.elbow, side.wrist],
    [side.shoulder, side.hip],
    [side.hip, side.knee],
    [side.knee, side.ankle],
    [side.ankle, side.foot],
  ].forEach(([from, to]) => {
    if (!visible(from) || !visible(to)) return;
    const start = point(from);
    const end = point(to);
    if (!start || !end) return;
    context.beginPath();
    context.moveTo(start.x, start.y);
    context.lineTo(end.x, end.y);
    context.stroke();
  });

  [
    { index: side.shoulder, label: "S" },
    { index: side.hip, label: "H" },
    { index: side.knee, label: "K" },
  ].forEach(({ index, label }) => {
    const joint = point(index);
    if (!joint || !visible(index)) return;
    context.beginPath();
    context.fillStyle = color;
    context.arc(joint.x, joint.y, 13, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = "rgba(255,255,255,.9)";
    context.lineWidth = 2;
    context.stroke();
    context.fillStyle = "#243027";
    context.font = "700 12px sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(label, joint.x, joint.y);
  });
}

function HistoryView({ workouts, onBack }: { workouts: Workout[]; onBack: () => void }) {
  return (
    <section className="page subpage">
      <button className="back-button" onClick={onBack}><ArrowLeft size={18} /> Today</button>
      <p className="eyebrow page-eyebrow">YOUR JOURNEY</p><h1>Your <em>history.</em></h1>
      <div className="history-summary"><span><Activity size={17} />{workouts.length} sessions</span><span><Timer size={17} />{workouts.reduce((sum, item) => sum + item.validSeconds, 0)} seconds held</span></div>
      {workouts.length === 0 ? <div className="empty-state"><span className="empty-icon"><History size={23} /></span><b>Your story starts here.</b><p>Every hold counts. Your completed sessions will find a home here.</p><button className="primary-button" onClick={onBack}>Start a session <ChevronRight size={16} /></button></div> : (
        <div className="history-list">{workouts.map((workout) => (
          <article className="history-card" key={workout.id}><div className="history-date"><span>{new Date(workout.date).toLocaleDateString(undefined, { weekday: "short" }).toUpperCase()}</span><b>{new Date(workout.date).getDate()}</b><small>{new Date(workout.date).toLocaleDateString(undefined, { month: "short" })}</small></div><div className="history-detail"><b>{formatTime(workout.validSeconds)} <small>total hold</small></b><span>{workout.sets.length} {workout.sets.length === 1 ? "set" : "sets"} · {workout.sets.join("s, ")}s</span></div><div className="form-score"><strong>{workout.formScore}%</strong><small>form</small></div></article>
        ))}</div>
      )}
    </section>
  );
}

function SettingsView({ preferences, onChange, onBack }: { preferences: Preferences; onChange: <K extends keyof Preferences>(key: K, value: Preferences[K]) => void; onBack: () => void }) {
  const [permission, setPermission] = useState<NotificationPermission>(typeof Notification === "undefined" ? "denied" : Notification.permission);
  const requestNotifications = async () => {
    if (typeof Notification === "undefined") {
      window.alert("Notifications are not supported by this browser.");
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result === "granted") onChange("notifications", true);
      else onChange("notifications", false);
    } catch (error) {
      console.error("Notification permission request failed", error);
      window.alert("Could not request notification permission. Check your browser settings.");
    }
  };
  return (
    <section className="page subpage">
      <button className="back-button" onClick={onBack}><ArrowLeft size={18} /> Today</button>
      <p className="eyebrow page-eyebrow">MAKE IT YOURS</p><h1>Small <em>preferences.</em></h1>
      <div className="settings-group">
        <p className="settings-heading">PRACTICE</p>
        <SettingRow icon={<Sparkles size={18} />} title="Progressive challenge" description="Suggest +5 seconds after consistent strong sessions." value={preferences.progressive} onToggle={(value) => onChange("progressive", value)} />
        <SettingRow icon={<Shield size={18} />} title="Streak freeze" description="Recovery days per week that keep your streak alive." trailing={<select value={preferences.freezeDays} onChange={(event) => onChange("freezeDays", Number(event.target.value))}><option value={0}>Off</option><option value={1}>1 day</option><option value={2}>2 days</option></select>} />
        <SettingRow icon={<Flame size={18} />} title="Hardcore reminders" description="With notifications on, repeat every 5 minutes until a valid 15-second hold." value={preferences.hardcore} onToggle={(value) => onChange("hardcore", value)} />
        {preferences.hardcore && <div className="nested-setting"><span>Repeat reminders every 5 minutes. Reminders stop when the session opens.</span></div>}
      </div>
      <div className="settings-group">
        <p className="settings-heading">REMINDERS & COACHING</p>
        <SettingRow icon={<Bell size={18} />} title="Workout notifications" description={permission === "granted" ? "Enabled while Plankly is open." : permission === "denied" ? "Blocked by your browser. Change site permissions to enable." : "Allow reminders for scheduled practice."} value={preferences.notifications && permission === "granted"} onToggle={(value) => { if (value) void requestNotifications(); else onChange("notifications", false); }} />
        {preferences.notifications && permission === "granted" && <div className="nested-setting input-setting"><label>Follow-up after <select value={preferences.overdueMinutes} onChange={(event) => onChange("overdueMinutes", Number(event.target.value))}><option value={10}>10 minutes</option><option value={12}>12 minutes</option><option value={15}>15 minutes</option></select></label></div>}
        <SettingRow icon={<Mic size={18} />} title="Voice coaching" description="Hands-free form cues and countdown." value={preferences.voice} onToggle={(value) => onChange("voice", value)} />
      </div>
      <div className="privacy-note"><Shield size={17} /><span><b>Your practice stays yours.</b><small>Pose tracking runs on this device. Camera video is never recorded or uploaded.</small></span></div>
      <div className="notification-limit"><Bell size={15} /><span>Web reminders need Plankly to stay open. Closed-app alarms require a native app or push server.</span></div>
    </section>
  );
}

function SettingRow({ icon, title, description, value, onToggle, trailing }: { icon: React.ReactNode; title: string; description: string; value?: boolean; onToggle?: (value: boolean) => void; trailing?: React.ReactNode }) {
  return <div className="setting-row"><span className="setting-icon">{icon}</span><span className="setting-copy"><b>{title}</b><small>{description}</small></span>{trailing ?? <button className={`switch ${value ? "on" : ""}`} onClick={() => onToggle?.(!value)} aria-label={`Toggle ${title}`}><span /></button>}</div>;
}
