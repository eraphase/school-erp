const manualForm = document.getElementById('manual-form');
const manualInput = document.getElementById('database-url');
const manualSubmit = document.getElementById('manual-submit');
const createForm = document.getElementById('create-form');
const databaseName = document.getElementById('database-name');
const adminPassword = document.getElementById('admin-password');
const adminPasswordField = document.getElementById('admin-password-field');
const createSubmit = document.getElementById('create-submit');
const message = document.getElementById('message');
const createPanel = document.getElementById('create-panel');
const manualPanel = document.getElementById('manual-panel');
const createLink = document.getElementById('create-link');
const manualLink = document.getElementById('manual-link');
const initialMessage = new URLSearchParams(window.location.search).get('message');

if (initialMessage) message.textContent = initialMessage;

createLink.addEventListener('click', async () => {
  createPanel.hidden = false;
  manualPanel.hidden = true;
  createLink.hidden = true;
  manualLink.hidden = false;
  try {
    const status = await window.eraDesktopSetup.getDatabaseStatus();
    adminPasswordField.hidden = !status.installed;
    adminPassword.required = false;
    message.textContent = status.installed
      ? 'PostgreSQL is already running. If this app set it up earlier, leave the password blank; it will try the saved password first. Otherwise, enter the PostgreSQL administrator password.'
      : 'PostgreSQL is not installed. The ERP will install it automatically; Windows may ask for Administrator approval.';
  } catch (error) {
    message.textContent = error.message || 'Could not check PostgreSQL installation status.';
  }
});

manualLink.addEventListener('click', () => {
  createPanel.hidden = true;
  manualPanel.hidden = false;
  createLink.hidden = false;
  manualLink.hidden = true;
  message.textContent = '';
});

manualForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  manualSubmit.disabled = true;
  message.textContent = 'Connecting to the local database…';

  try {
    await window.eraDesktopSetup.configureDatabase(manualInput.value.trim());
  } catch (error) {
    message.textContent = error.message || 'Could not start the local ERP service.';
    manualSubmit.disabled = false;
  }
});

window.eraDesktopSetup.onDatabaseProgress(({ message: progressMessage }) => {
  message.textContent = progressMessage;
});

createForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  createSubmit.disabled = true;
  message.textContent = 'Preparing your local PostgreSQL database…';

  try {
    await window.eraDesktopSetup.createDatabase({
      databaseName: databaseName.value.trim(),
      adminPassword: adminPassword.value,
    });
  } catch (error) {
    message.textContent = error.message || 'Could not create the local ERP database.';
    createSubmit.disabled = false;
  }
});
