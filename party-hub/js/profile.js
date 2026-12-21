// ==========================================================================
// Profile Modal (Change Name & Avatar)
// ==========================================================================

window.openProfileModal = function() {
    const modal = document.getElementById("profileModal");
    const nameInput = document.getElementById("profileNameInput");
    const picker = document.getElementById("profileAvatarPicker");
    if (!modal || !partyState.currentUser) return;

    if (nameInput) nameInput.value = partyState.currentUser.name;

    if (picker) {
        profileAvatarEditor = createAvatarEditor(picker, {
            initialColor: partyState.currentUser.color,
            initialFace: partyState.currentUser.avatar
        });
        if (profileAvatarEditor) {
            profileAvatarEditor.setHostCrown(!!partyState.isHost);
        }
    }

    modal.style.display = "flex";
};

window.closeProfileModal = function() {
    const modal = document.getElementById("profileModal");
    if (modal) modal.style.display = "none";
};

window.saveProfileModal = function() {
    if (!partyState.currentUser) return;
    const nameInput = document.getElementById("profileNameInput");
    const newName = nameInput ? nameInput.value.trim() : "";
    if (newName) {
        partyState.currentUser.name = newName;
    }
    if (profileAvatarEditor) {
        partyState.currentUser.avatar = profileAvatarEditor.getFaceDataUrl();
        partyState.currentUser.color = profileAvatarEditor.getColor();
    }

    try {
        sessionStorage.setItem(STORAGE_KEY_USER, JSON.stringify(partyState.currentUser));
    } catch (e) {}
    saveGlobalProfile(partyState.currentUser);

    syncPresence();
    sendSocketMessage({
        type: "UPDATE_USER",
        room: ROOM_CODE,
        user: partyState.currentUser
    });

    closeProfileModal();
    showToast(`Profil gespeichert: ${partyState.currentUser.name}`);
};
