/*
 * ABAP Clean Core AI Assistant - 主服务器文件
 * 
 * 此文件实现了一个基于 RAG（检索增强生成）技术的 AI 助手服务端
 * 主要功能包括：
 * 1. 提供 RESTful API 接口与前端交互
 * 2. 集成 DashScope Embedding API 实现向量化和语义搜索
 * 3. 基于知识库的内容检索增强生成（RAG）
 * 4. 支持流式响应，实现实时对话体验
 * 5. 自动端口检测和释放功能
 * 
 * 技术栈：Node.js + Express + OpenAI SDK
 * 作者：SAP Clean Core 开发团队
 * 版本：1.0.0
 */

// 引入核心依赖模块
const express = require('express');              // Express Web 框架
const cors = require('cors');                    // 跨域资源共享中间件
const fs = require('fs');                        // 文件系统操作
const path = require('path');                    // 路径处理工具
const OpenAI = require('openai');               // OpenAI 兼容客户端
require('dotenv').config();                      // 环境变量配置

// 创建 Express 应用实例
const app = express();
// 从环境变量获取端口号，默认为 3000
const port = process.env.PORT || 3000;

// 初始化 OpenAI 客户端
// 配置 DashScope API 作为 OpenAI 兼容接口
const client = new OpenAI({
    apiKey: process.env.DASHSCOPE_API_KEY,
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1'
});

// RAG 相关配置
const KNOWLEDGE_BASE_PATH = path.join(__dirname, 'knowledge_base', 'abap_clean_core.md');
// 存储知识库向量化的文本块及其向量表示
let knowledgeChunks = [];

// 计算两个向量之间的余弦相似度
// 用于衡量文本语义相似性，值越大表示越相似
function cosineSimilarity(vecA, vecB) {
    let dotProduct = 0;    // 向量点积
    let normA = 0;         // 向量A的模长
    let normB = 0;         // 向量B的模长
    
    // 遍历向量计算点积和各向量的平方和
    for (let i = 0; i < vecA.length; i++) {
        dotProduct += vecA[i] * vecB[i];
        normA += vecA[i] * vecA[i];
        normB += vecB[i] * vecB[i];
    }
    
    // 返回标准化后的相似度值（-1到1之间）
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

// 调用 DashScope Embedding API 进行文本向量化
// 使用 OpenAI SDK 格式包装 DashScope 接口
async function getEmbedding(text) {
    try {
        // 调用嵌入模型 API
        const response = await client.embeddings.create({
            model: "text-embedding-v3",
            input: text,
            encoding_format: "float"
        });
        
        // 返回文本对应的向量表示
        return response.data[0].embedding;
    } catch (error) {
        // 检查特定错误代码 - 权限被拒绝
        if (error.code === 'Model.AccessDenied' || (error.error && error.error.code === 'Model.AccessDenied')) {
             throw new Error('Model.AccessDenied');
        }
        // 记录其他 API 调用错误
        console.error('Embedding API Error:', error.message);
    }
    // 发生错误时返回 null
    return null;
}

// 初始化知识库：加载文件，切分文本块，进行向量化处理
// 这是 RAG 系统的核心初始化步骤
async function initKnowledgeBase() {
    const apiKey = process.env.DASHSCOPE_API_KEY;
    // 检查 API 密钥是否存在
    if (!apiKey) {
        console.warn('No API Key found, skipping knowledge base embedding.');
        return;
    }

    try {
        // 检查知识库文件是否存在
        if (fs.existsSync(KNOWLEDGE_BASE_PATH)) {
            // 读取文件内容
            const content = fs.readFileSync(KNOWLEDGE_BASE_PATH, 'utf8');
            
            // 按二级标题切分内容，保留结构化信息
            const rawChunks = content.split(/^## /gm).filter(c => c.trim().length > 0);
            
            console.log(`Loading knowledge base... found ${rawChunks.length} chunks.`);

            // 逐个处理文本块
            for (const chunk of rawChunks) {
                try {
                    // 重新添加标题标记，保持格式完整性
                    const text = '## ' + chunk.trim();
                    // 获取文本的向量表示
                    const embedding = await getEmbedding(text);
                    
                    // 向量化成功则保存到知识库
                    if (embedding) {
                        knowledgeChunks.push({ text, embedding });
                    }
                } catch (err) {
                    // 处理权限被拒绝的错误
                    if (err.message === 'Model.AccessDenied') {
                        console.warn('\n[WARNING] Embedding Model Access Denied. RAG feature will be disabled.');
                        console.warn('Please enable DashScope Embedding service in Alibaba Cloud Console.');
                        console.warn('Continuing without knowledge base...\n');
                        break; // 停止处理其他块
                    }
                    console.error('Error processing chunk:', err);
                }
                
                // 避免 API 限流，添加简单延时
                await new Promise(resolve => setTimeout(resolve, 100));
            }
            
            console.log(`Knowledge base initialized with ${knowledgeChunks.length} vectorized chunks.`);
        } else {
            console.warn('Knowledge base file not found:', KNOWLEDGE_BASE_PATH);
        }
    } catch (err) {
        console.error('Error initializing knowledge base:', err);
    }
}

// 从外部文件读取系统提示词
const SYSTEM_PROMPT_PATH = path.join(__dirname, 'system_prompt.txt');
let SYSTEM_PROMPT = '';

try {
    if (fs.existsSync(SYSTEM_PROMPT_PATH)) {
        SYSTEM_PROMPT = fs.readFileSync(SYSTEM_PROMPT_PATH, 'utf8');
        console.log('Successfully loaded System Prompt from system_prompt.txt');
    } else {
        console.warn('Warning: system_prompt.txt not found, using empty default prompt.');
    }
} catch (err) {
    console.error('Error reading system_prompt.txt:', err);
}

// 初始化知识库（异步执行，不阻塞服务器启动）
initKnowledgeBase();

// 配置 Express 中间件
app.use(cors());                    // 启用 CORS 支持
app.use(express.json());            // 解析 JSON 请求体
app.use(express.static('public'));  // 静态文件服务

// 自动检测并释放占用端口的进程
// 解决端口冲突问题，提高应用启动成功率
function releasePort(port) {
    return new Promise((resolve, reject) => {
        const platform = process.platform;
        let command = '';

        // 根据操作系统生成不同的端口检测命令
        if (platform === 'win32') {
            // Windows 系统使用 netstat 命令
            command = `netstat -ano | findstr :${port}`;
        } else {
            // Unix/Linux/macOS 系统使用 lsof 命令
            command = `lsof -i :${port} | grep LISTEN`;
        }

        // 执行端口检测命令
        require('child_process').exec(command, (err, stdout, stderr) => {
            if (err || !stdout) {
                // 端口未被占用，直接返回
                return resolve();
            }

            let pid = '';
            // 解析 Windows 系统的 netstat 输出格式
            if (platform === 'win32') {
                // Windows 输出示例：TCP    0.0.0.0:3000           0.0.0.0:0              LISTENING       12345
                const lines = stdout.trim().split('\n');
                for (const line of lines) {
                   const parts = line.trim().split(/\s+/);
                   // 查找包含目标端口的监听行
                   if (parts.length > 4 && parts[1].endsWith(`:${port}`)) {
                       pid = parts[parts.length - 1]; // PID 通常在最后一列
                       break;
                   }
                }
            } else {
                // 解析 Unix 系统的 lsof 输出格式
                // Unix 输出示例：node    12345 user ...
                const lines = stdout.trim().split('\n');
                 if (lines.length > 0) {
                     const parts = lines[0].trim().split(/\s+/);
                     pid = parts[1]; // PID 通常在第二列
                 }
            }

            // 如果找到占用端口的进程 PID，则终止该进程
            if (pid) {
                console.log(`Port ${port} is busy (PID: ${pid}), killing process...`);
                const killCommand = platform === 'win32' ? `taskkill /F /PID ${pid}` : `kill -9 ${pid}`;
                require('child_process').exec(killCommand, (killErr) => {
                    if (killErr) {
                        console.error(`Failed to kill process ${pid}:`, killErr);
                        // 即使失败也继续尝试启动，也许端口已经释放
                    } else {
                        console.log(`Process ${pid} killed successfully.`);
                    }
                    // 等待一段时间确保端口完全释放
                    setTimeout(resolve, 1000);
                });
            } else {
                resolve();
            }
        });
    });
}

// 处理聊天请求的主 API 端点
// 支持流式响应，提供实时对话体验
app.post('/api/chat', async (req, res) => {
    const { message, history, model, temperature } = req.body;

    // 验证请求参数
    if (!message) {
        return res.status(400).json({ error: 'Message is required' });
    }

    // 检查 API 密钥配置
    if (!process.env.DASHSCOPE_API_KEY) {
        console.error('DASHSCOPE_API_KEY is missing');
        return res.status(500).json({ error: 'Server configuration error: API Key missing' });
    }

    // 配置服务器发送事件（SSE）响应头
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    // 构建消息历史数组
    const messages = [
        { role: 'system', content: SYSTEM_PROMPT }
    ];

    // 追加历史消息记录
    if (Array.isArray(history)) {
        history.forEach(msg => {
            if (msg.role && msg.content) {
                messages.push({ role: msg.role, content: msg.content });
            }
        });
    }

    // --- RAG 逻辑开始 ---
    // 检索增强生成：基于知识库内容增强 AI 回答
    let ragContext = '';
    if (knowledgeChunks.length > 0) {
        try {
            // 获取用户输入的向量表示
            const userEmbedding = await getEmbedding(message);
            if (userEmbedding) {
                // 计算与所有知识库文本块的相似度并排序
                const scoredChunks = knowledgeChunks.map(chunk => ({
                    text: chunk.text,
                    score: cosineSimilarity(userEmbedding, chunk.embedding)
                })).sort((a, b) => b.score - a.score);

                // 选择最相关的前2个文本块，相似度阈值 0.3
                const topChunks = scoredChunks.filter(c => c.score > 0.3).slice(0, 2);
                
                if (topChunks.length > 0) {
                    // 构建检索到的上下文内容
                    ragContext = "\n\nReference Knowledge (ABAP Clean Core Guide):\n" + 
                                 topChunks.map(c => c.text).join("\n---\n");
                    console.log(`RAG: Found ${topChunks.length} relevant chunks for query.`);
                }
            }
        } catch (ragError) {
            console.error('RAG Error:', ragError);
        }
    }

    // 合并用户输入和检索到的上下文
    const finalUserMessage = ragContext 
        ? `${message}\n\n[System: The following is retrieved context to help answer the question]\n${ragContext}`
        : message;
    // --- RAG 逻辑结束 ---

    // 添加当前用户消息到历史记录
    messages.push({ role: 'user', content: finalUserMessage });

    try {
        // 调用 AI 模型生成回复（流式模式）
        const stream = await client.chat.completions.create({
            model: model || "qwen3-max", // 使用指定的模型，默认为 qwen3-max
            temperature: temperature !== undefined ? parseFloat(temperature) : 0.7, // 使用指定的温度，默认为 0.7
            messages: messages,
            stream: true,
        });

        // 流式处理 AI 回复
        for await (const chunk of stream) {
            const content = chunk.choices[0]?.delta?.content || '';
            if (content) {
                // 通过 SSE 发送增量内容
                res.write(`data: ${JSON.stringify({ content })}\n\n`);
            }
        }

        // 发送结束标志
        res.write('data: [DONE]\n\n');
        res.end();

    } catch (error) {
        console.error('API Error:', error.message);
        // 发送错误信息
        res.write(`data: ${JSON.stringify({ error: 'Failed to communicate with AI service: ' + error.message })}\n\n`);
        res.end();
    }
});

// 自动在默认浏览器中打开应用
function openBrowser(url) {
    const { exec } = require('child_process');
    const platform = process.platform;
    let command = '';

    if (platform === 'win32') {
        command = `start "" "${url}"`;
    } else if (platform === 'darwin') {
        command = `open "${url}"`;
    } else {
        command = `xdg-open "${url}"`;
    }

    exec(command, (error) => {
        if (error) {
            console.warn(`Failed to open browser: ${error.message}`);
            console.log(`Please manually open your browser and navigate to: ${url}`);
        } else {
            console.log(`Application opened in browser: ${url}`);
        }
    });
}

// 服务器启动流程
// 包含端口检测功能
releasePort(port).then(() => {
    app.listen(port, () => {
        console.log(`Server is running on port ${port}`);
        openBrowser(`http://localhost:${port}`);
    });
}).catch(err => {
    console.error('Error ensuring port availability:', err);
    // 即使出错也尝试启动服务器
    app.listen(port, () => {
        console.log(`Server is running on port ${port}`);
        openBrowser(`http://localhost:${port}`);
    });
});