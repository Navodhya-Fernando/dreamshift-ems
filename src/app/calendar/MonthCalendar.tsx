"use client";
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin from '@fullcalendar/interaction';
import type { EventClickArg, EventInput } from '@fullcalendar/core';

/** FullCalendar is the heaviest dependency in the app, so it is loaded only when the calendar renders. */
export default function MonthCalendar({ events, onEventClick }: { events: EventInput[]; onEventClick: (arg: EventClickArg) => void }) {
  return (
    <FullCalendar
      plugins={[dayGridPlugin, interactionPlugin]}
      initialView="dayGridMonth"
      events={events}
      eventClick={onEventClick}
      headerToolbar={{ left: "title", center: "", right: "today prev,next dayGridMonth,dayGridWeek" }}
      firstDay={1}
      buttonText={{ today: "Today", month: "Month", week: "Week" }}
      height="auto"
      aspectRatio={1.45}
    />
  );
}
