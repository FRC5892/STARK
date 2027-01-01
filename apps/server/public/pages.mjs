// Static, informational pages. No user data, client script or third-party
// resources are needed to read these pages, even when the database is down.
const pages = {
  home: {
    title: 'STARK',
    description: 'Robotics attendance and participation hours',
    content: `<header>
        <h1 class="stark-page-title"><span class="stark-brand">STARK</span></h1>
        <p class="public-subtitle">Student Time and Attendance Record Keeping</p>
        <p class="public-intro">Helps Energy Institute High School’s robotics teams track attendance and participation hours.</p>
        <p class="stark-muted">FIRST Robotics Competition teams 5892 and 6243</p>
      </header>
      <section aria-label="Open STARK" class="public-options">
        <article class="stark-panel public-option">
          <h2>Kiosk</h2>
          <p>Check in and out at a team meeting.</p>
          <a class="stark-button" href="/kiosk/">Open kiosk</a>
        </article>
        <article class="stark-panel public-option">
          <h2>Admin</h2>
          <p>Review attendance and participation hours. For authorized team staff.</p>
          <a class="stark-button" href="/admin/">Open Admin</a>
        </article>
      </section>
      <section>
        <h2>About STARK</h2>
        <p>Attendance is recorded at registered kiosks and reviewed by authorized team staff. Attendance is not publicly accessible.</p>
      </section>`,
  },
  privacy: {
    title: 'Privacy and security | STARK',
    description: 'How STARK handles attendance information',
    content: `<header>
        <a href="/">STARK home</a>
        <h1 class="stark-page-title"><span class="stark-brand">STARK</span> Privacy and security</h1>
        <p class="public-intro">STARK tracks attendance and participation hours for robotics meetings.</p>
      </header>
      <section>
        <h2>Information used for attendance</h2>
        <p>STARK uses the following information to match attendance to participants and calculate participation hours:</p>
        <ul>
          <li>Student ID, name, optional preferred first name and graduation year</li>
          <li>Check-in and checkout times, credited hours and attendance review history</li>
        </ul>
        <p>Team staff sign in with their approved accounts. STARK uses their name and email address for access and keeps a history of administrative actions.</p>
        <p>STARK does not collect grades, academic schedules or student contact information. It does not connect to the school’s student information system.</p>
      </section>
      <section>
        <h2>Access and sharing</h2>
        <p>Attendance is not available for public browsing. Authorized team staff can review attendance and participation hours. A registered kiosk shows current-day participation and check-in or checkout feedback for team meetings; it does not display full student IDs or individual attendance history.</p>
        <p>Only authorized System Admins can export attendance information. Attendance summaries may be shared with approved school personnel when authorized.</p>
      </section>
      <section>
        <h2>Security and retention</h2>
        <p>STARK uses encrypted connections, approved staff sign-in and registered kiosks. Access is checked by the server, and attendance reviews and administrative changes are recorded.</p>
        <p>Retention, access and recovery arrangements are to be agreed with the school before official use. The public information pages do not use analytics or request attendance information.</p>
      </section>
      <section>
        <h2>Questions and security concerns</h2>
        <p>For questions about attendance or access, contact your robotics team mentor. For security concerns, please <a href="https://github.com/FRC5892/STARK/blob/main/SECURITY.md">report privately</a> to the project maintainers. Do not include student information in public reports.</p>
        <p>STARK is an open-source project.</p>
      </section>`,
  },
};

export function publicPage(name) {
  const page = pages[name];
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#f4f6f9" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#111923" media="(prefers-color-scheme: dark)">
  <meta name="description" content="${page.description}">
  <link rel="icon" type="image/png" sizes="32x32" href="/public/favicon.png">
  <link rel="stylesheet" href="/public/brand.css">
  <link rel="stylesheet" href="/public/layout.css">
  <title>${page.title}</title>
</head>
<body>
  <main class="stark-ui public-shell">
    <div class="public-content">
      ${page.content}
      <footer class="public-footer">
        ${name === 'home' ? '<a href="/privacy/">Privacy and security</a>' : '<a href="/">Back to STARK</a>'}
        <a href="https://github.com/FRC5892/STARK">Project on GitHub</a>
      </footer>
    </div>
  </main>
</body>
</html>
`;
}
