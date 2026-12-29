import type { CalendarView } from './calendar'

export function syncAgenda(agenda: CalendarView['agenda'], week: CalendarView['week']) {
    // 日曜と翌月曜は別の週に属するため、表示中の2日を日付ごとに照合する。
    return agenda?.map(day => week.find(updated => updated.date === day.date) ?? day) ?? null
}
