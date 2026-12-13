export const CAMPUS_TOUR_STOPS = [
  {
    id: 'main-entrance',
    name: 'Karatina University Main Entrance',
    narration: 'Welcome to Karatina University. We are beginning this demonstration campus tour at the main entrance. The locations and descriptions on this tour are illustrative and do not state official university policies.',
    path: [],
  },
  {
    id: 'courtyard',
    name: 'Campus Courtyard',
    narration: 'We are passing through the campus courtyard. This outdoor route connects the main entrance with the academic and student-service building.',
    path: [{ x: 0, z: 23 }, { x: 0, z: 14 }],
  },
  {
    id: 'academic-building',
    name: 'Main Academic Building',
    narration: 'This is the main academic and student-services building in this demonstration environment. Its interior connects reception, administrative offices, teaching rooms and student facilities.',
    path: [{ x: 0, z: 1.7 }],
  },
  {
    id: 'reception',
    name: 'Main Reception',
    narration: 'This is the main reception area. In this demonstration model, visitors and students can start here for general assistance and directions.',
    path: [{ x: 0, z: -5 }],
  },
  {
    id: 'academic-registry',
    name: 'Academic Registry',
    narration: 'We are now inside the academic registry. This room represents an administrative space for academic records and related student services; its description is illustrative, not an official statement of Karatina University operations.',
    path: [{ x: 1.5, z: -7 }, { x: 1.5, z: -9 }, { x: 0, z: -11.95 }, { x: -3.1, z: -11.95 }, { x: -7.2, z: -11.8 }],
  },
  {
    id: 'examinations-office',
    name: 'Examinations Office',
    narration: 'This is the examinations office. In the tour model, it represents a place for examination administration and student examination enquiries. Please confirm actual services with the university.',
    path: [{ x: -3.1, z: -11.95 }, { x: 0, z: -13.5 }, { x: 0, z: -18.35 }, { x: -3.1, z: -18.35 }, { x: -5.2, z: -18.35 }],
  },
  {
    id: 'admissions-office',
    name: 'Admissions Office',
    narration: 'We are visiting the admissions office. This demonstration room represents a student-facing space for admissions enquiries; please check with Karatina University for current services and procedures.',
    path: [{ x: -3.1, z: -18.35 }, { x: 0, z: -18.35 }, { x: 0, z: -15.25 }, { x: -3.1, z: -15.25 }, { x: -5.2, z: -15.25 }],
  },
  {
    id: 'student-affairs',
    name: 'Student Affairs Office',
    narration: 'This is the student affairs office. In this illustrative environment, it represents a space for student support and enquiries. The narration is not a statement of official university policy.',
    path: [{ x: -3.1, z: -15.25 }, { x: 0, z: -17.5 }, { x: 0, z: -21.75 }, { x: -3.1, z: -21.75 }, { x: -5.2, z: -21.75 }],
  },
  {
    id: 'academic-advising',
    name: 'Academic Advising Office',
    narration: 'We are in the academic advising office. The UniGuide AI kiosk in reception can answer academic questions using the project’s existing NLP and expert-system demonstration data. Confirm important decisions with the Academic Registry.',
    path: [{ x: -3.1, z: -21.75 }, { x: 0, z: -22.5 }, { x: 0, z: -24.8 }, { x: -3.1, z: -24.8 }, { x: -7.1, z: -24.8 }],
  },
  {
    id: 'deans-office',
    name: 'Dean’s Office',
    narration: 'This is the dean’s office in the demonstration building. The room is included to show an academic leadership office; no official staffing or service information is implied.',
    path: [{ x: -3.1, z: -24.8 }, { x: 0, z: -26 }, { x: 0, z: -27.15 }, { x: -3.1, z: -27.15 }, { x: -4.8, z: -27.15 }],
  },
  {
    id: 'staff-offices',
    name: 'Staff Offices',
    narration: 'We are visiting the staff offices, represented here as a quiet work area. This is an illustrative room in the campus model.',
    path: [{ x: -4.8, z: -27.15 }, { x: -4.8, z: -28.2 }, { x: -8.5, z: -28.2 }, { x: -11.4, z: -28.2 }],
  },
  {
    id: 'computer-laboratory',
    name: 'Computer Laboratory',
    narration: 'This is the computer laboratory. The room is furnished with student workstations for a digital-learning environment. Its layout is part of this demonstration model.',
    path: [{ x: -8.5, z: -28.2 }, { x: -4.8, z: -28.2 }, { x: -4.8, z: -27.15 }, { x: -3.1, z: -27.15 }, { x: 0, z: -25 }, { x: 0, z: -13.5 }, { x: 3.1, z: -13.5 }, { x: 4.6, z: -13.5 }, { x: 4.6, z: -14.0 }, { x: 8.0, z: -14.2 }],
  },
  {
    id: 'library',
    name: 'Library',
    narration: 'We are now visiting the library, a demonstration space for academic research, independent study and learning resources. This model does not describe confirmed library services or opening hours.',
    path: [{ x: 4.6, z: -14.0 }, { x: 4.6, z: -13.5 }, { x: 3.1, z: -13.5 }, { x: 0, z: -15 }, { x: 0, z: -17.5 }, { x: 3.1, z: -17.5 }, { x: 5.3, z: -17.5 }],
  },
  {
    id: 'lecture-room',
    name: 'Lecture Room 01',
    narration: 'This is Lecture Room 01. It is arranged as a teaching space with desks, seating and a presentation screen for the campus-tour demonstration.',
    path: [{ x: 3.1, z: -17.5 }, { x: 0, z: -19.5 }, { x: 0, z: -22.8 }, { x: 3.1, z: -23.3 }, { x: 4.6, z: -23.3 }, { x: 5.2, z: -23.3 }],
  },
  {
    id: 'student-common-area',
    name: 'Student Common Area',
    narration: 'We are visiting the student common area, a shared lounge represented with informal seating. It is an illustrative campus space and does not imply official facilities or operating arrangements.',
    path: [{ x: 4.6, z: -23.3 }, { x: 3.1, z: -23 }, { x: 0, z: -25 }, { x: 0, z: -27.5 }, { x: 3.1, z: -27.5 }, { x: 5.0, z: -27.5 }],
  },
  {
    id: 'tour-return',
    name: 'Return to the Main Entrance',
    narration: 'This concludes the guided campus tour. You can continue exploring freely with the Walk Campus control, or visit the UniGuide AI kiosk at reception.',
    path: [{ x: 3.1, z: -27.5 }, { x: 0, z: -25 }, { x: 0, z: -11 }, { x: 1.5, z: -9 }, { x: 1.5, z: -5 }, { x: 0, z: -5 }, { x: 0, z: 1.7 }, { x: 0, z: 14 }, { x: 0, z: 23 }, { x: 0, z: 27 }],
  },
];

export const TOUR_DEFAULT_SPEED = 2.2;
export const TOUR_DEFAULT_SPEECH_RATE = 0.95;
export const TOUR_STOP_DWELL_MS = 3500;
