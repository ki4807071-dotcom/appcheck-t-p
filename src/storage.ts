export type Schedule = {
  id: string;
  days: number[];
  time: string;
  seconds: number;
  sets: number;
  restSeconds: number;
  enabled: boolean;
};

export type Workout = {
  id: string;
  date: string;
  validSeconds: number;
  formScore: number;
  sets: number[];
};

export type Preferences = {
  progressive: boolean;
  hardcore: boolean;
  voice: boolean;
  freezeDays: number;
  notifications: boolean;
  overdueMinutes: number;
};

const keys = {
  schedules: "plankly.schedules",
  workouts: "plankly.workouts",
  preferences: "plankly.preferences",
};

function read<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch (error) {
    console.error(`Could not read ${key} from local storage`, error);
    return fallback;
  }
}

export const loadSchedules = () => read<Schedule[]>(keys.schedules, []);
export const loadWorkouts = () => read<Workout[]>(keys.workouts, []);
export const loadPreferences = () =>
  read<Preferences>(keys.preferences, {
    progressive: false,
    hardcore: false,
    voice: false,
    freezeDays: 0,
    notifications: false,
    overdueMinutes: 12,
  });

export function saveSchedules(value: Schedule[]) {
  localStorage.setItem(keys.schedules, JSON.stringify(value));
}
export function saveWorkouts(value: Workout[]) {
  localStorage.setItem(keys.workouts, JSON.stringify(value));
}
export function savePreferences(value: Preferences) {
  localStorage.setItem(keys.preferences, JSON.stringify(value));
}

export function currentStreak(workouts: Workout[], freezeDays: number) {
  const completed = new Set(workouts.map((workout) => workout.date.slice(0, 10)));
  if (completed.size === 0) return 0;
  const earliest = new Date(`${[...completed].sort()[0]}T00:00:00`);
  const today = new Date();
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!completed.has(dateKey(date))) date.setDate(date.getDate() - 1);
  let streak = 0;
  let usedFreeze = 0;
  let currentWeek = "";
  while (date >= earliest) {
    const monday = new Date(date);
    monday.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    const week = dateKey(monday);
    if (week !== currentWeek) {
      currentWeek = week;
      usedFreeze = 0;
    }
    if (completed.has(dateKey(date))) {
      streak += 1;
    } else if (usedFreeze < freezeDays) {
      usedFreeze += 1;
    } else {
      break;
    }
    date.setDate(date.getDate() - 1);
  }
  return streak;
}

function dateKey(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}
