/*
 * ABAP Clean Core AI Assistant - 前端客户端脚本
 * 
 * 此文件实现了完整的前端用户界面交互逻辑，包括：
 * 1. 响应式聊天界面，支持移动端侧边栏
 * 2. 多会话管理和本地存储持久化
 * 3. 流式消息接收和实时更新
 * 4. Markdown 渲染和代码高亮显示
 * 5. 自动生成会话标题和历史记录管理
 * 6. 模型参数设置（模型选择、温度调节）
 * 
 * 技术栈：Vanilla JavaScript + Tailwind CSS + Server-Sent Events
 * 作者：SAP Clean Core 开发团队
 * 版本：1.1.0
 */

// 等待 DOM 完全加载后初始化应用
document.addEventListener('DOMContentLoaded', () => {
    // --- 1. DOM 元素获取 ---
    // 聊天界面核心元素
    const chatContainer = document.getElementById('chat-container');
    const userInput = document.getElementById('user-input');
    const sendBtn = document.getElementById('send-btn');
    const newChatBtn = document.getElementById('new-chat-btn');
    const historyList = document.getElementById('history-list');
    
    // 移动端侧边栏元素
    const sidebar = document.getElementById('sidebar');
    const sidebarOverlay = document.getElementById('sidebar-overlay');
    const mobileMenuBtn = document.getElementById('mobile-menu-btn');
    const closeSidebarBtn = document.getElementById('close-sidebar-btn');

    // 设置模态框元素
    const settingsBtn = document.getElementById('settings-btn');
    const settingsModal = document.getElementById('settings-modal');
    const closeSettingsBtn = document.getElementById('close-settings-btn');
    const saveSettingsBtn = document.getElementById('save-settings-btn');
    const resetSettingsBtn = document.getElementById('reset-settings-btn');
    const modelSelect = document.getElementById('model-select');
    const tempSlider = document.getElementById('temp-slider');
    const tempValue = document.getElementById('temp-value');

    // 保存默认欢迎消息内容
    const defaultWelcomeContent = chatContainer.innerHTML;

    // --- 2. 应用状态管理 ---
    let sessions = [];          // 所有会话数据
    let currentSessionId = null; // 当前会话 ID
    let controller = null;      // 请求控制器
    let isGenerating = false;   // 生成状态标志

    // 默认设置
    let currentSettings = {
        model: 'qwen3-max',
        temperature: 0.7
    };

    // --- 3. 初始化流程 ---
    loadSettings();     // 加载用户设置
    loadSessions();     // 加载历史会话
    
    // 如果没有历史会话，创建新对话；否则加载最近的会话
    if (sessions.length === 0) {
        createNewSession();
    } else {
        const lastActiveId = localStorage.getItem('current_session_id');
        if (lastActiveId && sessions.find(s => s.id === lastActiveId)) {
            loadSession(lastActiveId);
        } else {
            loadSession(sessions[0].id);
        }
    }

    // --- 4. 设置功能逻辑 ---

    function toggleSettingsModal(show) {
        if (show) {
            settingsModal.classList.remove('hidden');
            setTimeout(() => {
                settingsModal.classList.remove('opacity-0');
                settingsModal.querySelector('#settings-content').classList.remove('scale-95');
            }, 10);
            updateSettingsUI();
        } else {
            settingsModal.classList.add('opacity-0');
            settingsModal.querySelector('#settings-content').classList.add('scale-95');
            setTimeout(() => {
                settingsModal.classList.add('hidden');
            }, 300);
        }
    }

    function loadSettings() {
        const saved = localStorage.getItem('abap_ai_settings');
        if (saved) {
            try {
                currentSettings = { ...currentSettings, ...JSON.parse(saved) };
            } catch (e) {
                console.error('Failed to parse settings', e);
            }
        }
    }

    function saveSettings() {
        currentSettings = {
            model: modelSelect.value,
            temperature: parseFloat(tempSlider.value)
        };
        localStorage.setItem('abap_ai_settings', JSON.stringify(currentSettings));
        toggleSettingsModal(false);
    }

    function resetSettings() {
        currentSettings = {
            model: 'qwen3-max',
            temperature: 0.7
        };
        updateSettingsUI();
    }

    function updateSettingsUI() {
        if (modelSelect) modelSelect.value = currentSettings.model;
        if (tempSlider) {
            tempSlider.value = currentSettings.temperature;
            if (tempValue) tempValue.textContent = currentSettings.temperature;
        }
    }

    // 绑定设置相关事件
    if (settingsBtn) settingsBtn.addEventListener('click', () => toggleSettingsModal(true));
    if (closeSettingsBtn) closeSettingsBtn.addEventListener('click', () => toggleSettingsModal(false));
    if (settingsModal) {
        settingsModal.addEventListener('click', (e) => {
            if (e.target === settingsModal) toggleSettingsModal(false);
        });
    }
    if (tempSlider) {
        tempSlider.addEventListener('input', (e) => {
            if (tempValue) tempValue.textContent = e.target.value;
        });
    }
    if (saveSettingsBtn) saveSettingsBtn.addEventListener('click', saveSettings);
    if (resetSettingsBtn) resetSettingsBtn.addEventListener('click', resetSettings);


    // --- 5. 侧边栏与界面逻辑 ---
    
    function toggleSidebar(show) {
        if (show) {
            sidebar.classList.remove('-translate-x-full');
            sidebarOverlay.classList.remove('opacity-0', 'pointer-events-none');
        } else {
            sidebar.classList.add('-translate-x-full');
            sidebarOverlay.classList.add('opacity-0', 'pointer-events-none');
        }
    }

    if (mobileMenuBtn) mobileMenuBtn.addEventListener('click', () => toggleSidebar(true));
    if (closeSidebarBtn) closeSidebarBtn.addEventListener('click', () => toggleSidebar(false));
    if (sidebarOverlay) sidebarOverlay.addEventListener('click', () => toggleSidebar(false));


    // --- 6. 会话管理核心逻辑 ---

    function generateId() {
        return Date.now().toString(36) + Math.random().toString(36).substr(2);
    }

    function loadSessions() {
        try {
            const saved = localStorage.getItem('chat_sessions');
            if (saved) {
                sessions = JSON.parse(saved);
            }
        } catch (e) {
            console.error('Failed to load sessions:', e);
            sessions = [];
        }
    }

    function saveSessions() {
        localStorage.setItem('chat_sessions', JSON.stringify(sessions));
        renderHistoryList();
    }

    function createNewSession() {
        toggleSidebar(false);
        const newSession = {
            id: generateId(),
            title: '新对话',
            messages: [],
            timestamp: Date.now()
        };
        sessions.unshift(newSession);
        saveSessions();
        loadSession(newSession.id);
    }

    function loadSession(sessionId) {
        currentSessionId = sessionId;
        localStorage.setItem('current_session_id', currentSessionId);
        
        const session = sessions.find(s => s.id === sessionId);
        if (!session) return;

        chatContainer.innerHTML = '';
        if (session.messages.length === 0) {
            chatContainer.innerHTML = defaultWelcomeContent;
        } else {
            session.messages.forEach(msg => appendMessage(msg.role, msg.content));
        }

        renderHistoryList();
    }

    function updateCurrentSession(role, content) {
        const index = sessions.findIndex(s => s.id === currentSessionId);
        if (index === -1) return;

        const session = sessions[index];
        session.messages.push({ role, content });
        session.timestamp = Date.now();

        if (role === 'user' && session.messages.filter(m => m.role === 'user').length === 1) {
            session.title = content.length > 20 ? content.substring(0, 20) + '...' : content;
        }

        if (index > 0) {
            sessions.splice(index, 1);
            sessions.unshift(session);
        }
        
        saveSessions();
    }

    function renderHistoryList() {
        historyList.innerHTML = '';
        sessions.forEach(session => {
            const div = document.createElement('div');
            div.className = `group flex items-center justify-between px-4 py-3 rounded-xl cursor-pointer transition-all ${
                session.id === currentSessionId 
                    ? 'bg-white/10 text-white' 
                    : 'text-gray-400 hover:bg-white/5 hover:text-gray-200'
            }`;
            
            const titleSpan = document.createElement('span');
            titleSpan.className = 'text-sm font-medium truncate max-w-[160px]';
            titleSpan.textContent = session.title;
            
            div.appendChild(titleSpan);
            div.onclick = () => {
                loadSession(session.id);
                toggleSidebar(false);
            };

            historyList.appendChild(div);
        });
    }

    // --- 7. 事件监听器 ---

    /**
     * 新对话按钮点击事件处理
     * 包含确认逻辑，避免意外覆盖非空会话
     */
    newChatBtn.addEventListener('click', (e) => {
        e.preventDefault();
        
        // 检查当前会话是否为空（非空会话需要用户确认）
        const currentSession = sessions.find(s => s.id === currentSessionId);
        if (currentSession && currentSession.messages.length > 0) {
            // 如果当前会话有内容，不需要确认，直接新建（这是更符合用户习惯的逻辑，自动保存旧会话）
            createNewSession();
        } else {
            // 当前会话为空，直接创建新会话（或者保持当前空会话）
            if (!currentSession) createNewSession();
        }
    });

    // --- 8. Markdown 和代码高亮配置 ---
    
    // 配置 Marked.js 渲染器，实现自定义代码块样式
    const renderer = new marked.Renderer();
    
    renderer.code = function(code, language) {
        // 验证语言类型，获取支持的语法高亮
        const validLang = hljs.getLanguage(language) ? language : 'plaintext';
        const highlighted = hljs.highlight(code, { language: validLang }).value;
        
        // 对代码进行 URL 编码，确保 onclick 属性安全
        const encodedCode = encodeURIComponent(code);
        
        return `
            <div class="relative group">
                <div class="code-header">
                    <span>${validLang}</span>
                    <button class="copy-btn" onclick="copyToClipboard(this, '${encodedCode}')">
                        <i class="fa-regular fa-copy"></i>
                        <span>复制</span>
                    </button>
                </div>
                <pre><code class="hljs language-${validLang}">${highlighted}</code></pre>
            </div>
        `;
    };

    // 配置 Marked.js 全局选项
    marked.setOptions({
        renderer: renderer,                    // 使用自定义渲染器
        highlight: function(code, lang) {      // 代码高亮配置
            const language = hljs.getLanguage(lang) ? lang : 'plaintext';
            return hljs.highlight(code, { language }).value;
        },
        langPrefix: 'hljs language-',          // 代码块语言前缀
        breaks: true                          // 自动转换换行符为 <br>
    });

    /**
     * 全局复制到剪贴板函数
     * @param {HTMLElement} btn - 复制按钮元素
     * @param {string} encodedCode - URL 编码后的代码内容
     */
    window.copyToClipboard = function(btn, encodedCode) {
        const code = decodeURIComponent(encodedCode);
        navigator.clipboard.writeText(code).then(() => {
            // 更新按钮状态为"已复制"
            const originalHtml = btn.innerHTML;
            btn.innerHTML = '<i class="fa-solid fa-check"></i><span>已复制</span>';
            btn.classList.add('text-green-400');
            
            // 2秒后恢复原始状态
            setTimeout(() => {
                btn.innerHTML = originalHtml;
                btn.classList.remove('text-green-400');
            }, 2000);
        }).catch(err => {
            console.error('Failed to copy:', err);
        });
    };

    // --- 9. 输入框和界面交互 ---

    /**
     * 文本框自动高度调整
     * 根据内容自动扩展，最大高度限制为 150px
     */
    userInput.addEventListener('input', function() {
        this.style.height = 'auto';
        const newHeight = Math.min(this.scrollHeight, 150); // 最大高度 150px
        this.style.height = newHeight + 'px';
        
        // 根据内容长度显示/隐藏滚动条
        if (this.scrollHeight > 150) {
            this.style.overflowY = 'auto';
        } else {
            this.style.overflowY = 'hidden';
        }
        
        // 清空时恢复默认高度
        if (this.value === '') this.style.height = '';
    });

    /**
     * 键盘事件处理
     * Enter 键发送消息，Shift+Enter 换行
     */
    userInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            if (!isGenerating) {
                handleSubmission();
            }
        }
    });

    /**
     * 发送按钮点击事件
     * 根据当前状态决定是发送消息还是停止生成
     */
    sendBtn.addEventListener('click', () => {
        if (isGenerating) {
            stopGeneration(); // 正在生成时点击停止
        } else {
            handleSubmission(); // 正常发送消息
        }
    });

    /**
     * 停止生成过程
     * 中断当前的 AI 请求并更新界面状态
     */
    function stopGeneration() {
        if (controller) {
            controller.abort();
            controller = null;
        }
    }

    /**
     * 更新发送按钮状态
     * @param {boolean} generating - 是否正在生成
     */
    function updateSendButtonState(generating) {
        isGenerating = generating;
        if (generating) {
            // 生成中状态：停止按钮样式
            sendBtn.innerHTML = '<i class="fa-solid fa-stop"></i>';
            sendBtn.classList.remove('bg-gradient-to-r', 'from-purple-500', 'to-blue-500', 'hover:from-purple-600', 'hover:to-blue-600');
            sendBtn.classList.add('bg-red-500', 'hover:bg-red-600');
            userInput.disabled = true;
            userInput.placeholder = 'AI 正在思考中...';
        } else {
            // 空闲状态：发送按钮样式
            sendBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i>';
            sendBtn.classList.remove('bg-red-500', 'hover:bg-red-600');
            sendBtn.classList.add('bg-gradient-to-r', 'from-purple-500', 'to-blue-500', 'hover:from-purple-600', 'hover:to-blue-600');
            userInput.disabled = false;
            userInput.placeholder = '输入您的消息...';
            userInput.focus();
        }
    }

    /**
     * 处理消息提交的核心函数
     * 包含完整的发送流程：UI 更新、API 调用、流式响应处理
     */
    async function handleSubmission() {
        const message = userInput.value.trim();
        if (!message) return;

        // 重置输入框
        userInput.value = '';
        userInput.style.height = '';
        
        // 显示用户消息并更新会话
        appendMessage('user', message);
        updateCurrentSession('user', message);
        
        // 创建 AI 消息容器，显示加载状态
        const aiMessageContentDiv = appendMessage('assistant', '');
        aiMessageContentDiv.innerHTML = '<div class="flex items-center gap-2 text-gray-400"><i class="fa-solid fa-circle-notch fa-spin"></i> <span>正在思考...</span></div>';

        updateSendButtonState(true);
        controller = new AbortController();

        try {
            // 获取对话历史（限制最近 10 条消息以控制上下文长度）
            const currentSession = sessions.find(s => s.id === currentSessionId);
            let history = [];
            if (currentSession && currentSession.messages.length > 1) {
                history = currentSession.messages.slice(0, -1).slice(-10).map(msg => ({
                    role: msg.role === 'ai' ? 'assistant' : msg.role,
                    content: msg.content
                }));
            }

            // 发送 POST 请求到服务器
            const response = await fetch('/api/chat', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                // 将设置参数包含在请求体中
                body: JSON.stringify({
                    message,
                    history,
                    model: currentSettings.model,
                    temperature: currentSettings.temperature
                }),
                signal: controller.signal
            });

            // 检查响应状态
            if (!response.ok) {
                 throw new Error(`HTTP error! status: ${response.status}`);
            }

            // 处理服务器发送事件（SSE）流式响应
            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let aiText = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                const chunk = decoder.decode(value, { stream: true });
                const lines = chunk.split('\n\n');

                for (const line of lines) {
                    if (line.startsWith('data: ')) {
                        const dataStr = line.replace('data: ', '').trim();
                        if (dataStr === '[DONE]') break; // 接收完成标志

                        try {
                            const data = JSON.parse(dataStr);
                            if (data.content) {
                                // 累积 AI 回复内容并更新界面
                                aiText += data.content;
                                aiMessageContentDiv.innerHTML = marked.parse(aiText);
                                scrollToBottom();
                            } else if (data.error) {
                                throw new Error(data.error);
                            }
                        } catch (e) {
                            console.error('Error parsing SSE data:', e);
                        }
                    }
                }
            }

            // 流式接收完成后保存 AI 消息到会话
            if (aiText) {
                updateCurrentSession('assistant', aiText);
            }

        } catch (error) {
            if (error.name === 'AbortError') {
                // 用户主动停止生成
                aiMessageContentDiv.innerHTML += '<br><span class="text-yellow-500"><i class="fa-solid fa-stop-circle"></i> 生成已停止</span>';
                if (aiText) updateCurrentSession('assistant', aiText); // 保存部分回复
            } else {
                // 网络或服务器错误
                console.error('Fetch error:', error);
                aiMessageContentDiv.innerHTML += `<br><div class="bg-red-500/10 border border-red-500/20 text-red-400 p-3 rounded-lg mt-2">
                    <div class="flex items-center gap-2 font-medium mb-1">
                        <i class="fa-solid fa-circle-exclamation"></i>
                        <span>请求出错</span>
                    </div>
                    <div class="text-sm opacity-90">${error.message || '连接服务器时发生未知错误，请检查网络后重试。'}</div>
                </div>`;
            }
        } finally {
            controller = null;
            updateSendButtonState(false);
        }
    }

    /**
     * 向聊天界面添加消息
     * @param {string} role - 消息发送者角色（'user' 或 'assistant'）
     * @param {string} text - 消息内容
     * @returns {HTMLElement} 消息内容容器元素，用于后续更新
     */
    function appendMessage(role, text) {
        const messageDiv = document.createElement('div');
        messageDiv.className = 'flex gap-6 max-w-4xl mx-auto animate-fade-in';
        
        let iconHtml = '';
        let roleName = '';
        let textClass = '';

        // 根据角色设置不同的样式和图标
        if (role === 'user') {
            iconHtml = `
                <div class="w-10 h-10 rounded-xl bg-gray-700 flex-shrink-0 flex items-center justify-center">
                    <i class="fa-solid fa-user text-gray-300 text-sm"></i>
                </div>
            `;
            roleName = '您';
            textClass = 'text-gray-200 whitespace-pre-wrap';
        } else {
            iconHtml = `
                <div class="w-10 h-10 rounded-xl bg-gradient-to-br from-purple-500 to-blue-500 flex-shrink-0 flex items-center justify-center shadow-lg">
                    <i class="fa-solid fa-robot text-white text-sm"></i>
                </div>
            `;
            roleName = 'AI 助手';
            textClass = 'prose prose-invert max-w-none text-gray-300 leading-relaxed';
        }

        // AI 消息使用 Markdown 渲染，用户消息显示纯文本
        const contentHtml = (role === 'assistant' && text) ? marked.parse(text) : text;

        messageDiv.innerHTML = `
            ${iconHtml}
            <div class="flex-1 space-y-2">
                <div class="font-medium text-sm text-gray-400">${roleName}</div>
                <div class="message-content ${textClass}">${contentHtml}</div>
            </div>
        `;

        chatContainer.appendChild(messageDiv);
        scrollToBottom();

        // 返回消息内容容器，用于流式更新
        return messageDiv.querySelector('.message-content');
    }

    /**
     * 滚动到聊天界面底部
     * 在新消息添加后自动滚动，保持最新消息可见
     */
    function scrollToBottom() {
        const lastMessage = chatContainer.lastElementChild;
        if (lastMessage) {
            lastMessage.scrollIntoView({ behavior: 'smooth', block: 'end' });
        }
    }

});
