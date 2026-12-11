const year = document.getElementById("year");
if (year) year.textContent = new Date().getFullYear();

const form = document.getElementById("register-form");
const message = document.getElementById("form-message");

form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  message.textContent = "Creando tu cuenta...";
  const data = Object.fromEntries(new FormData(form).entries());

  try {
    const response = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "No se pudo completar el registro.");
    message.textContent = result.message;
    form.reset();
  } catch (error) {
    message.textContent = error.message === "Failed to fetch"
      ? "No se pudo conectar con el servidor. Comprueba que esté iniciado."
      : error.message;
  }
});