let text = 'a frame inside the box ran, without WebRTC'
try {
  new RTCPeerConnection()
  text = 'LEAK a frame inside the box has WebRTC'
} catch {}
top.postMessage({ child: text }, '*')
