const API_BASE = "http://localhost:5000";
let currentUser = null;
let currentChatInterval = null; // To stop polling when chat closes

// --- INIT ---
window.addEventListener('DOMContentLoaded', () => {
  checkAuth();
  loadRecentItems();

  // Setup Found Button
  document.getElementById('openFound').onclick = () => {
    if (!currentUser) return alert("Please login to report items.");
    openModal("Report Found Item", foundFormHtml);
    setTimeout(attachFoundHandlers, 50);
  };
});

// --- VIEW NAVIGATION ---
function switchView(viewName) {
  // Hide all views
  document.querySelectorAll('.view-section').forEach(el => el.classList.remove('active'));
  // Show selected
  document.getElementById(`view-${viewName}`).classList.add('active');

  if (viewName === 'browse') {
    applyFilters(); // Load items when entering browse
  }
}

// --- AUTH LOGIC (Keep existing) ---
function checkAuth() {
  const t = localStorage.getItem('auth_token');
  const u = localStorage.getItem('auth_user');
  if (t && u) { currentUser = JSON.parse(u); updateUIForLogin(); }
}
function updateUIForLogin() {
  const btn = document.getElementById('loginBtn');
  if (btn && currentUser) {
    btn.textContent = `Hi, ${currentUser.name.split(' ')[0]}`;
    btn.onclick = logout;
  }
}
function logout() {
  localStorage.clear(); window.location.reload();
}

// --- BROWSE & FILTER ---
async function applyFilters() {
  const search = document.getElementById('filterSearch').value;
  const category = document.getElementById('filterCategory').value;
  const sort = document.getElementById('filterSort').value;

  const container = document.getElementById('browseGrid');
  container.innerHTML = 'Loading...';

  try {
    const params = new URLSearchParams({ search, category, sort });
    const res = await fetch(`${API_BASE}/api/items?${params}`);
    const items = await res.json();

    if (items.length === 0) {
      container.innerHTML = '<p>No items found matching your filters.</p>';
      return;
    }

    container.innerHTML = items.map(item => `
      <div class="recent-card" style="background:white; padding:15px; border-radius:12px; box-shadow:0 2px 8px rgba(0,0,0,0.1);">
        ${item.imageUrl ? `<img src="${item.imageUrl}" style="width:100%; height:150px; object-fit:cover; border-radius:8px; margin-bottom:10px;">` : ''}
        <h3 style="margin:0 0 5px 0">${escapeHtml(item.title)}</h3>
        <span style="background:#eee; padding:2px 8px; border-radius:4px; font-size:12px;">${item.category}</span>
        <p style="font-size:14px; color:#555;">${escapeHtml(item.description)}</p>
        <small style="color:#888">📍 ${escapeHtml(item.location)}</small>
        <div style="margin-top:10px;">
          <button onclick="openItemDetails('${item._id}')" style="width:100%; background:var(--blue); color:white; border:none; padding:8px; border-radius:6px; cursor:pointer;">
            ${item.createdBy === (currentUser?.id) ? 'View Claims' : 'Claim / Chat'}
          </button>
        </div>
      </div>
    `).join("");

  } catch (err) { console.error(err); }
}

// --- CLAIM & CHAT SYSTEM ---

async function openItemDetails(itemId) {
  if (!currentUser) return alert("Please login to claim items.");

  // 1. Fetch Item Details
  const res = await fetch(`${API_BASE}/api/items/${itemId}`);
  const item = await res.json();

  // 2. Determine Role (Owner vs Claimant)
  const isOwner = item.createdBy === currentUser.id;

  if (isOwner) {
    // OWNER VIEW: Show list of people who claimed it
    if (item.claims.length === 0) return alert("No one has claimed this yet.");

    const claimsHtml = item.claims.map(c => `
      <div style="border:1px solid #ddd; padding:10px; margin-bottom:5px; border-radius:6px; display:flex; justify-content:space-between; align-items:center;">
        <span><strong>${escapeHtml(c.userName)}</strong> wants to claim this.</span>
        <button onclick="openChat('${item._id}', '${c._id}', '${c.userName}')" style="background:var(--blue); color:white; border:none; padding:5px 10px; border-radius:4px;">Chat</button>
      </div>
    `).join("");
    openModal("Claims for " + item.title, claimsHtml);

  } else {
    // CLAIMANT VIEW: Start/Continue Claim
    try {
      const claimRes = await fetch(`${API_BASE}/api/items/${item._id}/claim`, {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + localStorage.getItem('auth_token') }
      });
      const claim = await claimRes.json();

      // Open Chat immediately
      openChat(item._id, claim._id, "Owner");
    } catch (e) { alert("Error starting claim"); }
  }
}

function openChat(itemId, claimId, otherUserName) {
  const chatHtml = `
    <div class="chat-container">
      <div id="chatHistory" class="chat-history">Loading messages...</div>
      <div class="chat-input-area">
        <input type="text" id="chatInput" placeholder="Type a message..." style="flex:1; padding:10px; border:1px solid #ddd; border-radius:6px;">
        <button onclick="sendMessage('${itemId}', '${claimId}')" style="background:var(--blue); color:white; border:none; padding:0 20px; border-radius:6px;">Send</button>
      </div>
    </div>
  `;

  openModal(`Chat with ${otherUserName}`, chatHtml);

  // Start Polling for messages
  loadMessages(itemId, claimId);
  if (currentChatInterval) clearInterval(currentChatInterval);
  currentChatInterval = setInterval(() => loadMessages(itemId, claimId), 3000); // Poll every 3s
}

async function loadMessages(itemId, claimId) {
  const container = document.getElementById('chatHistory');
  if (!container) return; // Modal closed

  try {
    const res = await fetch(`${API_BASE}/api/items/${itemId}/claims/${claimId}`);
    const claim = await res.json();

    container.innerHTML = claim.messages.map(msg => {
      const isMe = msg.senderId === currentUser.id;
      return `<div class="message ${isMe ? 'msg-sent' : 'msg-received'}">${escapeHtml(msg.text)}</div>`;
    }).join("");

    // Auto scroll to bottom
    // container.scrollTop = container.scrollHeight; 
  } catch (e) { console.error(e); }
}

async function sendMessage(itemId, claimId) {
  const input = document.getElementById('chatInput');
  const text = input.value.trim();
  if (!text) return;

  input.value = ""; // Clear input immediately

  await fetch(`${API_BASE}/api/items/${itemId}/claims/${claimId}/message`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + localStorage.getItem('auth_token')
    },
    body: JSON.stringify({ text })
  });

  loadMessages(itemId, claimId); // Refresh immediately
}

// --- HELPER ---
function escapeHtml(text) {
  if (!text) return "";
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/* --- REUSE MODAL CODE FROM PREVIOUS STEP (Keep openModal/closeModal) --- */
let modalOverlay = null;
function openModal(title, contentHtml) {
  if (currentChatInterval) clearInterval(currentChatInterval); // Stop previous chat polling
  if (modalOverlay) closeModal();

  modalOverlay = document.createElement('div');
  modalOverlay.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;z-index:9999;";

  const modalBox = document.createElement('div');
  modalBox.style.cssText = "background:white;width:95%;max-width:500px;padding:25px;border-radius:12px;position:relative;max-height:90vh;overflow-y:auto;";

  modalBox.innerHTML = `
    <button onclick="closeModal()" style="position:absolute;top:10px;right:15px;background:none;border:none;font-size:24px;cursor:pointer;">&times;</button>
    <h3 style="margin-top:0; border-bottom:1px solid #eee; padding-bottom:10px;">${title}</h3>
    <div>${contentHtml}</div>
  `;
  modalOverlay.appendChild(modalBox);
  document.body.appendChild(modalOverlay);
  modalOverlay.onclick = (e) => { if (e.target === modalOverlay) closeModal(); };
}

window.closeModal = function () {
  if (currentChatInterval) clearInterval(currentChatInterval);
  if (modalOverlay) { modalOverlay.remove(); modalOverlay = null; }
};

// --- AUTH MODAL TEMPLATE (Keep existing loginFormHtml logic here...) ---
const loginFormHtml = `
  <div style="text-align:center;"><h2>Login / Sign Up</h2></div>
  <div style="display:flex; gap:10px; margin-bottom:15px; justify-content:center;">
    <button onclick="document.getElementById('loginForm').style.display='block';document.getElementById('registerForm').style.display='none'" style="padding:8px;">Login</button>
    <button onclick="document.getElementById('loginForm').style.display='none';document.getElementById('registerForm').style.display='block'" style="padding:8px;">Sign Up</button>
  </div>
  <form id="loginForm">
    <input type="email" id="l_email" placeholder="Email" required style="width:100%;padding:10px;margin-bottom:10px;">
    <input type="password" id="l_password" placeholder="Password" required style="width:100%;padding:10px;margin-bottom:10px;">
    <button type="submit" style="width:100%;padding:10px;background:var(--blue);color:white;">Login</button>
  </form>
  <form id="registerForm" style="display:none">
    <input type="text" id="r_name" placeholder="Name" required style="width:100%;padding:10px;margin-bottom:10px;">
    <input type="email" id="r_email" placeholder="Email (@bmsce.ac.in)" required style="width:100%;padding:10px;margin-bottom:10px;">
    <input type="password" id="r_password" placeholder="Password" required style="width:100%;padding:10px;margin-bottom:10px;">
    <button type="submit" style="width:100%;padding:10px;background:var(--accent);color:white;">Sign Up</button>
  </form>
`;
// ... (Add your openLoginModal and register/login handlers here from previous steps)
function openLoginModal() {
  openModal("Authentication", loginFormHtml);
  setTimeout(() => {
    document.getElementById('loginForm').onsubmit = handleLogin;
    document.getElementById('registerForm').onsubmit = handleRegister;
  }, 100);
}
// ... (Ensure handleLogin and handleRegister are defined as before) ...
async function handleLogin(e) { /* ... same as before ... */ }
async function handleRegister(e) { /* ... same as before ... */ }
async function loadRecentItems() { /* ... same as before ... */ }

// --- FOUND FORM TEMPLATE (Updated with Category) ---
const foundFormHtml = `
  <form id="foundForm">
    
    <select id="f_category" style="width:100%;padding:10px;margin:5px 0;">
      <option value="Electronics">Electronics</option>
      <option value="Books">Books/Notes</option>
      <option value="IDs">ID Cards/Keys</option>
      <option value="Clothing">Clothing</option>
      <option value="Others">Others</option>
    </select>
    <input type="file" id="f_image" accept="image/*">

    <!-- IMAGE PREVIEW -->
    <img id="imagePreview"
     style="display:none; width:100%; max-height:220px; object-fit:cover;
            margin-top:10px; border-radius:10px; border:1px solid #ddd;" />
    <input type="text" id="f_location" placeholder="Location" style="width:100%;padding:10px;margin:5px 0;">
    <input type="date" id="f_date" style="width:100%;padding:10px;margin:5px 0;">
    <textarea id="f_description" placeholder="Description" style="width:100%;padding:10px;margin:5px 0;"></textarea>
    <button type="submit" style="width:100%;background:var(--accent);color:white;padding:10px;border:none;margin-top:5px;">Report</button>
  </form>
`;


async function attachFoundHandlers() {
  document.getElementById("f_image").onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = document.getElementById("imagePreview");
      img.src = reader.result;
      img.style.display = "block";
    };
    reader.readAsDataURL(file);
  };
  document.getElementById("foundForm").onsubmit = async (e) => {
    e.preventDefault();
    const token = localStorage.getItem('auth_token');
    try {
      const res = await fetch(API_BASE + "/api/items", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
        body: JSON.stringify({
          title: document.getElementById("f_title").value,
          category: document.getElementById("f_category").value, // Sent category
          location: document.getElementById("f_location").value,
          dateFound: document.getElementById("f_date").value,
          description: document.getElementById("f_description").value
        })
      });
      if (!res.ok) throw new Error("Failed");
      closeModal();
      switchView('browse'); // Go to browse view to see it
      alert("Reported!");
    } catch (err) { alert("Error reporting item."); }
  };
}