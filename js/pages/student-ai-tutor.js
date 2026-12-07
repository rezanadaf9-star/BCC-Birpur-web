import { mountShell } from '../shared/shell.js';
// AI Tutor as a full portal page: same header + sidebar as every student page. The chat itself is the original demo tutor
// (js/legacy-ai-tutor.js, unchanged: it answers only its built-in prepared questions and is NOT a connected AI model).
const { content } = await mountShell({ role: 'student', active: 'ai-tutor.html', title: 'AI Tutor', subtitle: 'Ask your doubt' });
content.innerHTML = `<div class="ai-tutor-page">
  <!-- Kept in the page (hidden) because the original script looks these buttons up by id. -->
  <div hidden><button id="writtenModeButton" type="button"></button><button id="chatModeButton" type="button"></button><button id="voiceModeButton" type="button"></button></div>
  <section class="ai-tutor-window">
    <div class="ai-chat-header">
      <div class="ai-chat-title">
        <div class="ai-chat-logo"><img src="../images/ai-company.png" alt=""></div>
        <div class="company-name"><strong>Myelin AI by Nadaf</strong>
          <div class="ai-online-status"><span class="online-dot"></span><span>Your personal learning assistant</span></div></div>
      </div>
      <div class="ai-model-selector">
        <button class="model-selector-button" id="modelSelectorButton" type="button">
          <span class="model-selector-left"><span class="selected-model-icon" id="selectedModelIcon">S</span><span id="selectedModelName">Myelin Smart</span></span>
          <i class="fa-solid fa-chevron-down"></i></button>
        <div class="model-dropdown" id="modelDropdown">
          <button class="model-option selected" data-model="Myelin Smart" type="button"><span class="model-option-icon">S</span><span>Myelin Smart</span><i class="fa-solid fa-check model-check"></i></button>
          <button class="model-option" data-model="Myelin Vision" type="button"><span class="model-option-icon">V</span><span>Myelin Vision</span><i class="fa-solid fa-check model-check"></i></button>
          <button class="model-option" data-model="Myelin Pro" type="button"><span class="model-option-icon">P</span><span>Myelin Pro</span><i class="fa-solid fa-check model-check"></i></button>
        </div>
      </div>
      <button class="ai-fullscreen-button" id="aiFullscreenButton" type="button" hidden aria-hidden="true" tabindex="-1"><i class="fa-solid fa-expand"></i></button>
    </div>
    <div class="ai-chat-body" id="aiChatBody">
      <div class="ai-welcome-state" id="aiWelcomeState">
        <div class="ai-welcome-icon"><img src="../images/ai-company.png" alt=""></div>
        <h2>What would you like to learn?</h2>
        <p>Ask questions, understand difficult topics, practice problems, or get help with your studies.</p>
        <div class="suggested-prompts">
          <button class="suggested-prompt" type="button">3 months study plan to get 90% + in 10th BSEB</button>
          <button class="suggested-prompt" type="button">Career options after class 10</button>
          <button class="suggested-prompt" type="button">Give me practice questions for 10th as PYQs</button>
          <button class="suggested-prompt" type="button">Explain Mendel's laws</button>
          <button class="suggested-prompt" type="button">Explain Newton's third law</button>
          <button class="suggested-prompt" type="button">Explain quadratic equation step by step</button>
        </div>
      </div>
      <div class="chat-messages" id="chatMessages"></div>
      <div class="ai-typing-indicator" id="aiTypingIndicator">
        <div class="typing-avatar"><img src="../images/ai-company.png" alt="Myelin AI"></div>
        <div class="typing-bubble"><span></span><span></span><span></span></div>
      </div>
      <div class="voice-mode-panel" id="voiceModePanel">
        <div class="voice-visualizer"><span class="voice-ring ring-one"></span><span class="voice-ring ring-two"></span><span class="voice-ring ring-three"></span>
          <div class="voice-center-icon"><i class="fa-solid fa-microphone"></i></div></div>
        <h2>Myelin AI</h2><p>Talk naturally with Myelin AI and learn through voice-based conversations.</p>
        <button class="start-voice-button" id="startVoiceButton" type="button"><i class="fa-solid fa-microphone"></i> Start Voice Session</button>
      </div>
    </div>
    <div class="ai-chat-input-area" id="textInputArea">
      <div class="chat-input-wrapper">
        <button class="input-action-button" id="attachmentButton" type="button" title="Attach file"><i class="fa-solid fa-plus"></i></button>
        <textarea id="chatInput" rows="1" placeholder="Ask Nadaf Creates anything..."></textarea>
        <button class="input-action-button" id="microphoneButton" type="button" title="Use microphone"><i class="fa-solid fa-microphone mic"></i></button>
        <button class="send-message-button" id="sendMessageButton" type="button" title="Send message"><i class="fa-solid fa-arrow-up"></i></button>
      </div>
      <div class="ai-input-hint"><span><i class="fa-solid fa-shield-halved"></i> Study-focused assistant</span><span>Enter to send</span></div>
    </div>
    <div class="ai-window-footer">Myelin AI can make mistakes. Always verify important academic information.</div>
  </section>
</div>`;
// Load the original tutor script now that its elements exist (it binds by id at load time).
await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '../js/legacy-ai-tutor.js';
    s.onload = resolve;
    s.onerror = () => reject(new Error('AI Tutor script could not be loaded'));
    document.body.append(s);
});
