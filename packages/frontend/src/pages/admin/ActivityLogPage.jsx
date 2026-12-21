import ActivityLogPanel from '../../components/common/ActivityLogPanel'
import { useTour } from '../../hooks/useTour.jsx'

const DEAN_ACTIVITY_STEPS = [
  {
    target: '#tour-activity-categories',
    title: 'Filter by Category',
    content: 'Switch between Courses, Faculty & Specs, Rooms, Policy & Hours, Roles, Schedules, Department, and Accounts.',
    disableBeacon: true,
    placement: 'bottom',
  },
  {
    target: '#tour-activity-search',
    title: 'Search Changes',
    content: 'Filter by person, role, course code, room, or changed field.',
    placement: 'bottom',
  },
  {
    target: '#tour-activity-actions',
    title: 'Info, Export & Refresh',
    content: 'Check visibility rules via the info badge, export to CSV, or refresh for new events.',
    placement: 'bottom',
  },
  {
    target: '#tour-activity-feed',
    title: 'Change Timeline',
    content: 'Chronological feed grouped by date showing who changed what and when.',
    placement: 'top',
  },
]

export default function ActivityLogPage() {
  const { TourElement } = useTour('adminActivityLog', DEAN_ACTIVITY_STEPS)

  return (
    <>
      {TourElement}
      <ActivityLogPanel
        mode="page"
        role="dean"
        infoTitle="Department Activity Log"
        infoItems={[
          { key: 'scope', label: 'Visibility', text: 'Shows all edits made inside your department by Deans, Program Chairs, and Faculty.' },
          { key: 'tracked', label: 'Tracked', text: 'Courses, faculty ranks, specializations, preferences, rooms, policies, roles, and schedules.' },
          { key: 'export', label: 'Export', text: 'Use Export CSV to download the currently filtered timeline.' },
        ]}
      />
    </>
  )
}
