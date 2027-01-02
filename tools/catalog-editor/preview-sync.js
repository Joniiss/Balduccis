"use strict";

const previewChannel = new BroadcastChannel("balduccis-site-preview");
previewChannel.addEventListener("message", (event) => {
    if (event.data === "catalog-saved") {
        window.location.reload();
    }
});
