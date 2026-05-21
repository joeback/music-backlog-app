const state = {
  items: []
};

const elements = {
  addForm: document.querySelector("#add-form"),
  urlInput: document.querySelector("#url-input"),
  status: document.querySelector("#status"),
  unheardList: document.querySelector("#unheard-list"),
  heardList: document.querySelector("#heard-list"),
  unheardCount: document.querySelector("#unheard-count"),
  heardCount: document.querySelector("#heard-count"),
  template: document.querySelector("#card-template")
};

elements.addForm.addEventListener("submit", handleAdd);

await loadItems();

async function loadItems() {
  setStatus("Loading inbox...");
  const response = await fetch("/api/items");
  state.items = await response.json();
  render();
  setStatus("");
}

async function handleAdd(event) {
  event.preventDefault();
  const url = elements.urlInput.value.trim();
  if (!url) {
    return;
  }

  setStatus("Scanning link...");

  try {
    const response = await fetch("/api/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url })
    });

    if (!response.ok) {
      throw new Error((await response.json()).error || "Could not scan link");
    }

    const item = await response.json();
    state.items.unshift(item);
    elements.addForm.reset();
    render();
    setStatus("Link added to inbox.");
  } catch (error) {
    setStatus(error.message, true);
  }
}

function render() {
  const unheard = state.items.filter((item) => item.status !== "heard");
  const heard = state.items.filter((item) => item.status === "heard");

  elements.unheardCount.textContent = String(unheard.length);
  elements.heardCount.textContent = String(heard.length);

  renderList(elements.unheardList, unheard);
  renderList(elements.heardList, heard);
}

function renderList(target, items) {
  target.innerHTML = "";

  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "empty panel";
    empty.textContent = "No items here.";
    target.append(empty);
    return;
  }

  for (const item of items) {
    const fragment = elements.template.content.cloneNode(true);
    const card = fragment.querySelector(".track-card");
    const editForm = fragment.querySelector(".edit-form");

    fragment.querySelector(".source-host").textContent = item.sourceHost;
    fragment.querySelector(".track-title").textContent = item.title || "Unknown title";
    fragment.querySelector(".track-artist").textContent = item.artist || "Unknown artist";
    fragment.querySelector('[data-field="platform"]').textContent = item.platform || item.sourceHost || "Unknown";
    fragment.querySelector('[data-field="label"]').textContent = item.label || "Unknown";
    fragment.querySelector('[data-field="releaseDate"]').textContent = item.releaseDate || "Unknown";
    fragment.querySelector('[data-field="genres"]').textContent = item.genres?.join(", ") || "Unclassified";
    fragment.querySelector('[data-field="scanSummary"]').textContent = item.scanSummary || "No scan summary";

    const link = fragment.querySelector(".track-link");
    link.href = item.url;

    const pillRow = fragment.querySelector(".pill-row");
    for (const genre of item.genres || []) {
      pillRow.append(createPill(genre));
    }
    if (item.platform) {
      pillRow.append(createPill(item.platform));
    }
    if (item.djable) {
      pillRow.append(createPill("DJable", true));
    }

    if (!pillRow.children.length) {
      pillRow.append(createPill("Needs review"));
    }

    const toggleButton = fragment.querySelector('[data-action="toggle-heard"]');
    toggleButton.textContent = item.status === "heard" ? "Move back to inbox" : "Mark heard";
    toggleButton.addEventListener("click", async () => {
      await patchItem(item.id, {
        status: item.status === "heard" ? "unheard" : "heard"
      });
    });

    fragment.querySelector('[data-action="delete"]').addEventListener("click", async () => {
      await deleteItem(item.id);
    });

    fragment.querySelector('[data-action="rescan"]').addEventListener("click", async () => {
      setStatus("Rescanning item...");
      const response = await fetch(`/api/items/${item.id}/rescan`, { method: "POST" });
      if (!response.ok) {
        setStatus("Rescan failed.", true);
        return;
      }
      replaceItem(await response.json());
      setStatus("Item rescanned.");
    });

    fragment.querySelector('[data-action="edit"]').addEventListener("click", () => {
      populateEditForm(editForm, item);
      editForm.classList.remove("hidden");
      card.classList.add("editing");
    });

    fragment.querySelector('[data-action="cancel-edit"]').addEventListener("click", () => {
      editForm.classList.add("hidden");
      card.classList.remove("editing");
    });

    editForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const formData = new FormData(editForm);
      await patchItem(item.id, {
        title: formData.get("title"),
        artist: formData.get("artist"),
        label: formData.get("label"),
        releaseDate: formData.get("releaseDate"),
        genres: String(formData.get("genres") || "")
          .split(",")
          .map((value) => value.trim())
          .filter(Boolean),
        notes: formData.get("notes"),
        djable: formData.get("djable") === "on"
      });
    });

    target.append(fragment);
  }
}

function populateEditForm(form, item) {
  form.elements.title.value = item.title || "";
  form.elements.artist.value = item.artist || "";
  form.elements.label.value = item.label || "";
  form.elements.releaseDate.value = item.releaseDate || "";
  form.elements.genres.value = (item.genres || []).join(", ");
  form.elements.notes.value = item.notes || "";
  form.elements.djable.checked = Boolean(item.djable);
}

async function patchItem(id, patch) {
  const response = await fetch(`/api/items/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch)
  });

  if (!response.ok) {
    setStatus("Could not save item.", true);
    return;
  }

  replaceItem(await response.json());
  setStatus("Item updated.");
}

async function deleteItem(id) {
  const response = await fetch(`/api/items/${id}`, { method: "DELETE" });
  if (!response.ok) {
    setStatus("Could not delete item.", true);
    return;
  }

  state.items = state.items.filter((item) => item.id !== id);
  render();
  setStatus("Item deleted.");
}

function replaceItem(item) {
  const index = state.items.findIndex((entry) => entry.id === item.id);
  if (index === -1) {
    state.items.unshift(item);
  } else {
    state.items[index] = item;
  }
  render();
}

function createPill(text, strong = false) {
  const span = document.createElement("span");
  span.className = strong ? "pill pill-strong" : "pill";
  span.textContent = text;
  return span;
}

function setStatus(message, isError = false) {
  elements.status.textContent = message;
  elements.status.dataset.error = isError ? "true" : "false";
}
