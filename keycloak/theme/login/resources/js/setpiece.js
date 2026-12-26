// Keycloak's password page labels the username field as "username", but the field's id is kc-attempted-username, so
// a screen reader gets no name for it. Point the label at the field.
document.addEventListener("DOMContentLoaded", () => {
  const field = document.getElementById("kc-attempted-username");
  const label = document.querySelector('label[for="username"]');
  if (field && label) label.htmlFor = field.id;
});
