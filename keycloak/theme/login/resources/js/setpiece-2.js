// Some of Keycloak's labels name an id that no field on the page has, so a screen reader gets no name for the field.
// Point each at its field: the username on the password page, then the two on the page that sets up two-step sign-in.
document.addEventListener("DOMContentLoaded", () => {
  const point = (label, id) => {
    if (label && document.getElementById(id)) label.htmlFor = id;
  };
  point(document.querySelector('label[for="username"]'), "kc-attempted-username");
  const setUp = document.querySelectorAll("#kc-totp-settings-form label.pf-v5-c-form__label");
  point(setUp[0], "totp");
  point(setUp[1], "userLabel");
});
