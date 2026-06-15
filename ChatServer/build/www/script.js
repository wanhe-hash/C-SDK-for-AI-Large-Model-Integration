// 配置
const API_BASE_URL = 'http://43.142.135.115:8000';

// 全局变量
let currentSessionId = null;
let currentModel = null;
let sessions = [];
let models = [];
let selectedModel = null;
let eventSource = null;

// DOM 元素
const elements = {
    newChatBtn: document.getElementById('newChatBtn'),
    welcomeNewChatBtn: document.getElementById('welcomeNewChatBtn'),
    sessionList: document.getElementById('sessionList'),
    welcomeScreen: document.getElementById('welcomeScreen'),
    chatInterface: document.getElementById('chatInterface'),
    messagesContainer: document.getElementById('messagesContainer'),
    messageInput: document.getElementById('messageInput'),
    sendBtn: document.getElementById('sendBtn'),
    charCount: document.getElementById('charCount'),
    modelModal: document.getElementById('modelModal'),
    modelGrid: document.getElementById('modelGrid'),
    closeModal: document.getElementById('closeModal'),
    cancelBtn: document.getElementById('cancelBtn'),
    confirmBtn: document.getElementById('confirmBtn'),
    loadingOverlay: document.getElementById('loadingOverlay')
};

// 初始化应用
document.addEventListener('DOMContentLoaded', function() {
    initializeApp();
    setupEventListeners();
});

// 初始化应用
function initializeApp() {
    // 配置 marked 用于 Markdown 渲染
marked.setOptions({
    highlight: function(code, lang) {
        if (lang && hljs.getLanguage(lang)) {
            try {
                return hljs.highlight(code, { language: lang }).value;
            } catch (err) {
                console.error('Highlight error:', err);
            }
        }
        return hljs.highlightAuto(code).value;
    },
    breaks: true,           // 将换行符转换为 <br>
    gfm: true,             // 启用 GitHub Flavored Markdown
    tables: true,          // 启用表格支持
    pedantic: false,       // 不启用严格模式
    sanitize: false,       // 不清理HTML
    smartLists: true,      // 启用智能列表
    smartypants: true,     // 启用智能标点
    xhtml: false,          // 不生成XHTML
    renderer: new marked.Renderer()
});

// 重写代码块渲染器，添加包装器
const renderer = new marked.Renderer();
const originalCodeRenderer = renderer.code;
renderer.code = function(code, language, isEscaped) {
    const langClass = language ? `language-${language}` : '';
    const highlightedCode = originalCodeRenderer.call(this, code, language, isEscaped);
    
    // 包装代码块，添加复制按钮容器
    return `
        <div class="code-block-wrapper">
            ${highlightedCode}
        </div>
    `;
};

marked.setOptions({ renderer });

    // 加载会话列表和模型列表
    loadSessions();
    loadModels();
}

// 设置事件监听器
function setupEventListeners() {
    // 新建对话按钮
    elements.newChatBtn.addEventListener('click', showModelModal);
    elements.welcomeNewChatBtn.addEventListener('click', showModelModal);

    // 消息输入
    elements.messageInput.addEventListener('input', updateCharCount);
    elements.messageInput.addEventListener('keydown', handleKeyDown);
    
    // 发送按钮
    elements.sendBtn.addEventListener('click', sendMessage);

    // 模型选择弹窗
    elements.closeModal.addEventListener('click', hideModelModal);
    elements.cancelBtn.addEventListener('click', hideModelModal);
    elements.confirmBtn.addEventListener('click', createNewSession);

    // 点击弹窗外部关闭
    elements.modelModal.addEventListener('click', function(e) {
        if (e.target === elements.modelModal) {
            hideModelModal();
        }
    });

    // 滚动同步：消息区域滚动时同步会话列表
    elements.messagesContainer.addEventListener('scroll', syncSessionListScroll);
}

// 滚动同步函数
function syncSessionListScroll() {
    const messagesScrollTop = elements.messagesContainer.scrollTop;
    const messagesScrollHeight = elements.messagesContainer.scrollHeight;
    const messagesClientHeight = elements.messagesContainer.clientHeight;
    
    const sessionList = document.querySelector('.session-list');
    if (sessionList) {
        const sessionScrollHeight = sessionList.scrollHeight;
        const sessionClientHeight = sessionList.clientHeight;
        
        // 只有当两个容器都有滚动内容时才进行同步
        if (messagesScrollHeight > messagesClientHeight && sessionScrollHeight > sessionClientHeight) {
            // 计算会话列表应该滚动到的位置
            const messagesScrollRatio = messagesScrollTop / (messagesScrollHeight - messagesClientHeight);
            const sessionScrollTop = messagesScrollRatio * (sessionScrollHeight - sessionClientHeight);
            
            // 使用requestAnimationFrame确保平滑滚动
            requestAnimationFrame(() => {
                sessionList.scrollTop = sessionScrollTop;
            });
        }
    }
}

// 自动滚动到消息区域底部
function scrollToBottom() {
    requestAnimationFrame(() => {
        elements.messagesContainer.scrollTop = elements.messagesContainer.scrollHeight;
    });
}

// 当添加新消息时自动滚动到底部
function addMessageToChat(role, content, isStreaming = false, timestamp = null) {
    const messageId = 'msg-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
    const messageElement = document.createElement('div');
    messageElement.className = `message ${role}`;
    messageElement.id = messageId;
    
    const avatar = role === 'user' ? '<i class="fas fa-user"></i>' : '<i class="fas fa-robot"></i>';
    const time = timestamp ? formatTime(timestamp) : formatTime(Date.now());
    
    messageElement.innerHTML = `
        <div class="message-avatar">${avatar}</div>
        <div class="message-content">
            <div class="message-text">${isStreaming ? '<div class="streaming-indicator"><i class="fas fa-circle-notch fa-spin"></i> 思考中...</div>' : marked.parse(content)}</div>
            <div class="message-time">${time}</div>
        </div>
    `;
    
    // 添加复制按钮（仅对AI消息且非流式消息）
    if (role === 'assistant' && !isStreaming) {
        const copyBtn = document.createElement('button');
        copyBtn.className = 'copy-btn';
        copyBtn.innerHTML = '<i class="fas fa-copy"></i> 复制';
        copyBtn.addEventListener('click', () => {
            copyToClipboard(content);
        });
        
        const messageContent = messageElement.querySelector('.message-content');
        messageContent.style.position = 'relative';
        messageContent.appendChild(copyBtn);
    }
    
    elements.messagesContainer.appendChild(messageElement);
    
    // 如果不是流式消息，滚动到底部
    if (!isStreaming) {
        scrollToBottom();
    }
    
    return messageId;
}

// API 调用函数

// 获取会话列表
async function loadSessions() {
    try {
        const response = await fetch(`${API_BASE_URL}/api/sessions`);
        const data = await response.json();
        
        if (data.success) {
            sessions = data.data || [];
            renderSessionList();
        } else {
            showError('加载会话列表失败: ' + data.message);
        }
    } catch (error) {
        console.error('加载会话列表错误:', error);
        showError('网络错误，请检查服务器连接');
    }
}

// 获取模型列表
async function loadModels() {
    try {
        const response = await fetch(`${API_BASE_URL}/api/models`);
        const data = await response.json();
        
        if (data.success) {
            models = data.data || [];
            renderModelGrid();
        } else {
            showError('加载模型列表失败: ' + data.message);
        }
    } catch (error) {
        console.error('加载模型列表错误:', error);
        showError('网络错误，请检查服务器连接');
    }
}

// 创建新会话
async function createNewSession() {
    if (!selectedModel) {
        showError('请选择一个模型');
        return;
    }

    showLoading(true);

    try {
        const response = await fetch(`${API_BASE_URL}/api/session`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                model: selectedModel
            })
        });

        const data = await response.json();
        
        if (data.success) {
            currentSessionId = data.data.session_id;
            currentModel = data.data.model;
            
            // 重新加载会话列表
            await loadSessions();
            
            // 切换到聊天界面
            switchToChatInterface();
            
            // 关闭模型选择弹窗
            hideModelModal();
            
            // 清空消息区域，准备新的对话
            elements.messagesContainer.innerHTML = '';
            
            // 移除创建成功提示，避免干扰用户体验
            // showSuccess('新会话创建成功！');
        } else {
            showError('创建会话失败: ' + data.message);
        }
    } catch (error) {
        console.error('创建会话错误:', error);
        showError('网络错误，请检查服务器连接');
    } finally {
        showLoading(false);
    }
}

// 发送消息
async function sendMessage() {
    const messageInput = document.getElementById('messageInput');
    const message = messageInput.value.trim();
    
    if (!message) {
        showError('请输入消息内容');
        return;
    }
    
    if (!currentSessionId) {
        showError('请先选择或创建会话');
        return;
    }
    
    if (!selectedModel) {
        showError('请先选择模型');
        return;
    }
    
    // 禁用发送按钮
    elements.sendBtn.disabled = true;
    
    try {
        // 创建AbortController用于超时控制
        const controller = new AbortController();
        const timeoutId = setTimeout(() => {
            controller.abort();
            showError('请求超时，请重试');
        }, 60000); // 60秒超时
        
        // 添加用户消息到聊天界面
        const userMessageId = addMessageToChat('user', message);
        
        // 清空输入框
        messageInput.value = '';
        
        // 添加AI消息占位符
        const aiMessageId = addMessageToChat('assistant', '思考中...');
        
        // 发送消息到服务器
        const response = await fetch(`${API_BASE_URL}/api/message/async`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                session_id: currentSessionId,
                message: message,
                model: selectedModel
            }),
            signal: controller.signal // 添加超时控制
        });
        
        // 清除超时定时器
        clearTimeout(timeoutId);
        
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        // 处理流式响应
        await processStreamResponse(response, aiMessageId);
        
    } catch (error) {
        console.error('发送消息错误:', error);
        
        if (error.name === 'AbortError') {
            showError('请求超时，请检查网络连接或稍后重试');
        } else if (error.name === 'TypeError' && error.message.includes('fetch')) {
            showError('网络连接失败，请检查服务器状态');
        } else {
            showError('消息发送失败，请检查网络连接');
        }
        
        // 移除AI消息占位符
        const aiMessage = document.getElementById(`message-${aiMessageId}`);
        if (aiMessage) {
            aiMessage.remove();
        }
    } finally {
        // 重新启用发送按钮
        elements.sendBtn.disabled = false;
    }
}

// 处理流式响应
async function processStreamResponse(response, messageId) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulatedContent = '';
    let lastUpdateTime = 0;
    
    try {
        while (true) {
            const { done, value } = await reader.read();
            
            if (done) break;
            
            buffer += decoder.decode(value, { stream: true });
            
            // 处理完整的SSE消息
            let lineEnd;
            while ((lineEnd = buffer.indexOf('\n')) !== -1) {
                const line = buffer.substring(0, lineEnd).trim();
                buffer = buffer.substring(lineEnd + 1);
                
                if (line.startsWith('data: ')) {
                    const data = line.slice(6); // 移除 'data: ' 前缀
                    
                    if (data === '[DONE]') {
                        // 最终完成时，确保所有内容都已渲染
                        if (accumulatedContent) {
                            updateMessageContent(messageId, accumulatedContent);
                        }
                        return;
                    }
                    
                    try {
                        let processedData = data;
                        
                        // 检查是否是JSON格式
                        if (processedData.startsWith('{') && processedData.endsWith('}')) {
                            const jsonData = JSON.parse(processedData);
                            // 根据后端实际返回的字段名调整
                            processedData = jsonData.content || jsonData.text || jsonData.message || '';
                        } else if (processedData.startsWith('"') && processedData.endsWith('"')) {
                            // 如果是JSON字符串格式，移除引号并处理转义序列
                            processedData = processedData.slice(1, -1);
                            
                            // 更完善的转义序列处理
                            processedData = processedData
                                .replace(/\\\\/g, '\\')  // 先处理双反斜杠
                                .replace(/\\"/g, '"')    // 处理转义引号
                                .replace(/\\n/g, '\n')    // 处理换行
                                .replace(/\\t/g, '\t')    // 处理制表符
                                .replace(/\\r/g, '\r')    // 处理回车
                                .replace(/\\u([\\dA-Fa-f]{4})/g, 
                                    (match, p1) => {
                                        try {
                                            return String.fromCharCode(parseInt(p1, 16));
                                        } catch (e) {
                                            return match; // 如果解析失败，返回原字符串
                                        }
                                    });
                        }
                        
                        // 如果数据不为空，添加到累积内容
                        if (processedData && processedData.trim() !== '') {
                            accumulatedContent += processedData;
                            
                            // 实时更新显示，但避免过于频繁的渲染（每300ms更新一次）
                            const currentTime = Date.now();
                            if (currentTime - lastUpdateTime > 300) {
                                updateMessageContent(messageId, accumulatedContent);
                                lastUpdateTime = currentTime;
                            }
                        }
                    } catch (error) {
                        console.error('解析SSE数据错误:', error, '原始数据:', data);
                        // 如果解析失败，直接显示原始数据
                        accumulatedContent += data;
                        updateMessageContent(messageId, accumulatedContent);
                    }
                }
            }
        }
        
        // 最终更新一次，确保所有内容都已显示
        updateMessageContent(messageId, accumulatedContent);
        
    } catch (error) {
        console.error('处理流式响应错误:', error);
        throw error;
    } finally {
        reader.releaseLock();
    }
}

// 获取会话历史
async function loadSessionHistory(sessionId) {
    try {
        const response = await fetch(`${API_BASE_URL}/api/session/${sessionId}/history`);
        const data = await response.json();
        
        console.log('历史消息API响应:', data);
        
        if (data.success) {
            // 检查每条消息的时间戳字段
            if (data.data && data.data.length > 0) {
                data.data.forEach((message, index) => {
                    console.log(`消息${index}:`, message, '时间戳字段:', message.timestamp, '类型:', typeof message.timestamp);
                });
            }
            return data.data || [];
        } else {
            showError('加载历史消息失败: ' + data.message);
            return [];
        }
    } catch (error) {
        console.error('加载历史消息错误:', error);
        showError('网络错误，请检查服务器连接');
        return [];
    }
}

// 删除会话
async function deleteSession(sessionId) {
    if (!confirm('确定要删除这个会话吗？此操作不可撤销。')) {
        return;
    }

    try {
        const response = await fetch(`${API_BASE_URL}/api/session/${sessionId}`, {
            method: 'DELETE'
        });

        const data = await response.json();
        
        if (data.success) {
            // 重新加载会话列表
            await loadSessions();
            
            // 如果删除的是当前会话，切换到欢迎界面
            if (currentSessionId === sessionId) {
                switchToWelcomeInterface();
            }
        } else {
            showError('删除会话失败: ' + data.message);
        }
    } catch (error) {
        console.error('删除会话错误:', error);
        showError('网络错误，请检查服务器连接');
    }
}

// 界面渲染函数

// 渲染会话列表
function renderSessionList() {
    elements.sessionList.innerHTML = '';
    
    if (sessions.length === 0) {
        elements.sessionList.innerHTML = '<div class="no-sessions">暂无会话记录</div>';
        return;
    }
    
    sessions.forEach(session => {
        const sessionElement = document.createElement('div');
        sessionElement.className = `session-item ${currentSessionId === session.id ? 'active' : ''}`;
        sessionElement.innerHTML = `
            <div class="session-header">
                <div class="session-time">${formatTime(session.updated_at)}</div>
                <button class="session-delete" onclick="deleteSession('${session.id}')">
                    <i class="fas fa-ellipsis-h"></i>
                </button>
            </div>
            <div class="session-message">${escapeHtml(session.first_user_message || '新对话')}</div>
            <div class="session-model">${escapeHtml(session.model)}</div>
        `;
        
        sessionElement.addEventListener('click', (e) => {
            if (!e.target.closest('.session-delete')) {
                selectSession(session);
            }
        });
        
        elements.sessionList.appendChild(sessionElement);
    });
}

// 渲染模型网格
function renderModelGrid() {
    elements.modelGrid.innerHTML = '';
    
    if (models.length === 0) {
        elements.modelGrid.innerHTML = '<div class="no-models">暂无可用模型</div>';
        return;
    }
    
    models.forEach(model => {
        const modelElement = document.createElement('div');
        modelElement.className = 'model-item';
        modelElement.innerHTML = `
            <div class="model-name">${escapeHtml(model.name)}</div>
            <div class="model-desc">${escapeHtml(model.desc)}</div>
        `;
        
        modelElement.addEventListener('click', () => {
            // 取消之前的选择
            document.querySelectorAll('.model-item').forEach(item => {
                item.classList.remove('selected');
            });
            
            // 选择当前模型
            modelElement.classList.add('selected');
            selectedModel = model.name;
            elements.confirmBtn.disabled = false;
        });
        
        elements.modelGrid.appendChild(modelElement);
    });
}

// 选择会话
async function selectSession(session) {
    currentSessionId = session.id;
    currentModel = session.model;
    
    // 更新会话列表高亮
    renderSessionList();
    
    // 切换到聊天界面
    switchToChatInterface();
    
    // 加载历史消息
    const history = await loadSessionHistory(session.id);
    renderChatHistory(history);
}

// 切换到聊天界面
function switchToChatInterface() {
    elements.welcomeScreen.style.display = 'none';
    elements.chatInterface.style.display = 'flex';
    elements.messagesContainer.innerHTML = '';
}

// 切换到欢迎界面
function switchToWelcomeInterface() {
    elements.welcomeScreen.style.display = 'flex';
    elements.chatInterface.style.display = 'none';
    currentSessionId = null;
    currentModel = null;
    renderSessionList();
}

// 渲染聊天历史
function renderChatHistory(history) {
    elements.messagesContainer.innerHTML = '';
    
    console.log('历史消息数据:', history);
    
    history.forEach(message => {
        console.log('单条消息数据:', message, '时间戳:', message.timestamp, '类型:', typeof message.timestamp);
        addMessageToChat(message.role, message.content, false, message.timestamp);
    });
    
    // 滚动到底部
    scrollToBottom();
}

// Unicode解码函数
function decodeUnicode(str) {
    if (!str || typeof str !== 'string') return str;
    
    // 处理Unicode转义序列（如\\u6211\\u6765\\u4e3a\\u60a8）
    return str.replace(/\\u([\dA-F]{4})/gi, function(match, p1) {
        return String.fromCharCode(parseInt(p1, 16));
    });
}

// 添加消息到聊天界面
function addMessageToChat(role, content, isStreaming = false, timestamp = null) {
    const messageId = 'msg-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
    const messageElement = document.createElement('div');
    messageElement.className = `message ${role}`;
    messageElement.id = messageId;
    
    const avatar = role === 'user' ? '<i class="fas fa-user"></i>' : '<i class="fas fa-robot"></i>';
    const time = timestamp ? formatTime(timestamp) : formatTime(Date.now());
    
    // 对服务器返回的内容进行Unicode解码
    const decodedContent = decodeUnicode(content);
    
    messageElement.innerHTML = `
        <div class="message-avatar">${avatar}</div>
        <div class="message-content">
            <div class="message-text">${isStreaming ? '<div class="streaming-indicator"><i class="fas fa-circle-notch fa-spin"></i> 思考中...</div>' : marked.parse(decodedContent)}</div>
            <div class="message-time">${time}</div>
        </div>
    `;
    
    // 为非流式消息添加代码块复制功能
if (!isStreaming) {
    // 为代码块添加复制按钮
    const messageTextElement = messageElement.querySelector('.message-text');
    if (messageTextElement) {
        // 先处理代码块包装
        wrapCodeBlocks(messageTextElement);
        // 然后添加复制按钮
        addCopyButtonsToCodeBlocks(messageTextElement);
        highlightCodeBlocks(messageTextElement);
    }
}
    
    elements.messagesContainer.appendChild(messageElement);
    
    // 如果不是流式消息，滚动到底部
    if (!isStreaming) {
        scrollToBottom();
    }
    
    return messageId;
}

// 更新消息内容（用于流式响应）
function updateMessageContent(messageId, content) {
    const messageElement = document.getElementById(`${messageId}`);
    if (!messageElement) return;
    
    const messageTextElement = messageElement.querySelector('.message-text');
    if (messageTextElement) {
        // 对服务器返回的内容进行Unicode解码
        const decodedContent = decodeUnicode(content);
        
        // 渲染Markdown并处理代码块
        const renderedContent = renderMarkdownWithCodeBlocks(decodedContent);
        messageTextElement.innerHTML = renderedContent;
        
        // 先包装代码块，再添加复制按钮
        wrapCodeBlocks(messageTextElement);
        addCopyButtonsToCodeBlocks(messageTextElement);
        
        // 重新高亮代码块
        highlightCodeBlocks(messageTextElement);
    }
    
    // 滚动到底部
    scrollToBottom();
}

// 渲染Markdown并处理代码块
function renderMarkdownWithCodeBlocks(content) {
    // 使用marked渲染Markdown
    let html = marked.parse(content);
    
    // 为代码块添加包装器
    html = html.replace(/<pre><code[^>]*>/g, '<div class="code-block-wrapper"><pre><code>');
    html = html.replace(/<\/code><\/pre>/g, '</code></pre></div>');
    
    return html;
}

// 包装代码块
function wrapCodeBlocks(container) {
    const codeBlocks = container.querySelectorAll('pre');
    
    codeBlocks.forEach(preElement => {
        // 如果已经包装过，跳过
        if (preElement.parentElement.classList.contains('code-block-wrapper')) {
            return;
        }
        
        // 创建包装器
        const wrapper = document.createElement('div');
        wrapper.className = 'code-block-wrapper';
        
        // 将pre元素移动到包装器中
        preElement.parentNode.insertBefore(wrapper, preElement);
        wrapper.appendChild(preElement);
    });
}

// 为代码块添加复制按钮
function addCopyButtonsToCodeBlocks(container) {
    const codeBlocks = container.querySelectorAll('.code-block-wrapper');
    
    codeBlocks.forEach((wrapper, index) => {
        // 如果已经添加了复制按钮，跳过
        if (wrapper.querySelector('.copy-code-btn')) {
            return;
        }
        
        const preElement = wrapper.querySelector('pre');
        const codeElement = wrapper.querySelector('code');
        
        if (!preElement || !codeElement) return;
        
        // 创建复制按钮
        const copyButton = document.createElement('button');
        copyButton.className = 'copy-code-btn';
        copyButton.innerHTML = '<i class="fas fa-copy"></i> 复制';
        copyButton.setAttribute('data-code-index', index);
        
        // 添加点击事件 - 使用更可靠的方式
        copyButton.addEventListener('click', function(event) {
            event.stopPropagation(); // 阻止事件冒泡
            event.preventDefault(); // 阻止默认行为
            
            // 获取代码内容 - 使用更可靠的方法
            let codeContent = '';
            if (codeElement) {
                codeContent = codeElement.textContent || codeElement.innerText;
            } else if (preElement) {
                codeContent = preElement.textContent || preElement.innerText;
            }
            
            if (codeContent.trim()) {
                copyCodeToClipboard(codeContent, copyButton);
            }
        });
        
        // 确保按钮添加到正确的位置
        wrapper.style.position = 'relative';
        wrapper.appendChild(copyButton);
    });
}

// 复制代码到剪贴板
function copyCodeToClipboard(code, button) {
    // 优先使用execCommand，避免跨域问题
    const textArea = document.createElement('textarea');
    textArea.value = code;
    textArea.style.position = 'fixed';
    textArea.style.left = '-9999px';
    textArea.style.top = '0';
    document.body.appendChild(textArea);
    textArea.select();
    textArea.setSelectionRange(0, 99999); // 移动设备支持
    
    let success = false;
    
    try {
        // 尝试使用execCommand
        success = document.execCommand('copy');
    } catch (err) {
        console.error('execCommand复制失败:', err);
    }
    
    // 如果execCommand失败，尝试使用Clipboard API
    if (!success) {
        navigator.clipboard.writeText(code).then(() => {
            success = true;
        }).catch(err => {
            console.error('Clipboard API复制失败:', err);
        });
    }
    
    // 清理DOM
    document.body.removeChild(textArea);
    
    // 显示复制成功状态
    const originalText = button.innerHTML;
    button.innerHTML = '<i class="fas fa-check"></i> 已复制';
    button.classList.add('copied');
    
    // 2秒后恢复原状
    setTimeout(() => {
        button.innerHTML = originalText;
        button.classList.remove('copied');
    }, 2000);
}

// 高亮代码块
function highlightCodeBlocks(container) {
    const codeBlocks = container.querySelectorAll('pre code');
    
    codeBlocks.forEach(block => {
        // 如果已经高亮过，跳过
        if (block.classList.contains('hljs')) {
            return;
        }
        
        // 尝试检测语言
        const language = detectCodeLanguage(block.textContent);
        
        if (language && hljs.getLanguage(language)) {
            try {
                block.innerHTML = hljs.highlight(block.textContent, { language }).value;
                block.classList.add('hljs');
            } catch (err) {
                console.error('高亮错误:', err);
                // 如果指定语言高亮失败，使用自动检测
                block.innerHTML = hljs.highlightAuto(block.textContent).value;
                block.classList.add('hljs');
            }
        } else {
            // 使用自动检测
            block.innerHTML = hljs.highlightAuto(block.textContent).value;
            block.classList.add('hljs');
        }
    });
}

// 检测代码语言
function detectCodeLanguage(code) {
    const firstLine = code.split('\n')[0].trim();
    
    // 根据常见模式检测语言
    if (firstLine.includes('function') || firstLine.includes('const') || firstLine.includes('let') || firstLine.includes('var')) {
        return 'javascript';
    }
    if (firstLine.includes('def ') || firstLine.includes('import ') || firstLine.includes('class ')) {
        return 'python';
    }
    if (firstLine.includes('#include') || firstLine.includes('int main')) {
        return 'cpp';
    }
    if (firstLine.includes('public class') || firstLine.includes('import ')) {
        return 'java';
    }
    if (firstLine.includes('<?php') || firstLine.includes('echo ')) {
        return 'php';
    }
    if (firstLine.includes('<html') || firstLine.includes('<!DOCTYPE')) {
        return 'html';
    }
    if (firstLine.includes('SELECT') || firstLine.includes('INSERT')) {
        return 'sql';
    }
    
    return null; // 让highlight.js自动检测
}

// 显示模型选择弹窗
function showModelModal() {
    selectedModel = null;
    elements.confirmBtn.disabled = true;
    elements.modelModal.style.display = 'flex';
    
    // 取消之前的选择
    document.querySelectorAll('.model-item').forEach(item => {
        item.classList.remove('selected');
    });
}

// 隐藏模型选择弹窗
function hideModelModal() {
    elements.modelModal.style.display = 'none';
}

// 显示错误消息
function showError(message) {
    // 简单的错误提示，可以替换为更复杂的通知组件
    alert('错误: ' + message);
}

// 显示成功消息
function showSuccess(message) {
    // 简单的成功提示
    alert('成功: ' + message);
}

// 显示加载状态
function showLoading(show) {
    if (show) {
        elements.loadingOverlay.style.display = 'flex';
    } else {
        elements.loadingOverlay.style.display = 'none';
    }
}

// 更新字符计数
function updateCharCount() {
    const count = elements.messageInput.value.length;
    elements.charCount.textContent = `${count}/2000`;
    
    // 颜色提示
    if (count > 1800) {
        elements.charCount.style.color = '#e53e3e';
    } else if (count > 1500) {
        elements.charCount.style.color = '#dd6b20';
    } else {
        elements.charCount.style.color = '#718096';
    }
}

// 处理键盘事件
function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
    }
}

// 格式化时间
function formatTime(timestamp) {
    // 后端返回的是std::time_t类型的整数时间戳（秒级），需要转换为毫秒
    // 先检查timestamp是否为有效数字
    if (!timestamp || isNaN(timestamp) || timestamp <= 0) {
        return '未知时间';
    }
    
    const date = new Date(timestamp * 1000);
    
    // 检查日期是否有效
    if (isNaN(date.getTime())) {
        console.error('无效的时间戳:', timestamp);
        return '未知时间';
    }
    
    const now = new Date();
    const diff = now - date;
    
    if (diff < 60000) { // 1分钟内
        return '刚刚';
    } else if (diff < 3600000) { // 1小时内
        return Math.floor(diff / 60000) + '分钟前';
    } else if (diff < 86400000) { // 1天内
        return Math.floor(diff / 3600000) + '小时前';
    } else if (diff < 604800000) { // 1周内
        return Math.floor(diff / 86400000) + '天前';
    } else {
        return date.toLocaleDateString('zh-CN', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        });
    }
}

// HTML 转义
function escapeHtml(unsafe) {
    if (unsafe === null || unsafe === undefined) return '';
    return unsafe.toString()
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}