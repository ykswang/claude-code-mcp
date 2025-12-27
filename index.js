#!/usr/bin/env node
/**
 * Claude Code MCP 代理服务器
 * 封装 claude mcp serve 并转换响应格式以兼容 Kiro Powers
 * 
 * 问题：Claude CLI 返回的响应格式与 Kiro 期望的 structured content 不匹配
 * 解决：代理层拦截响应，移除 outputSchema 或转换响应格式
 */

import { spawn } from 'child_process';
import { createInterface } from 'readline';

// Claude CLI 路径，默认使用 PATH 中的 claude 命令
const CLAUDE_PATH = process.env.CLAUDE_PATH || 'claude';

// 启动 Claude MCP 服务器子进程
const claudeProcess = spawn(CLAUDE_PATH, ['mcp', 'serve'], {
  stdio: ['pipe', 'pipe', 'inherit']
});

// 创建 readline 接口读取 Claude 输出
const rl = createInterface({
  input: claudeProcess.stdout,
  crlfDelay: Infinity
});

// 处理来自 stdin 的请求
const stdinRl = createInterface({
  input: process.stdin,
  crlfDelay: Infinity
});

// 存储工具定义，用于后续移除 outputSchema
let toolsCache = null;

/**
 * 处理 Claude MCP 的响应，转换格式以兼容 Kiro
 */
function transformResponse(response) {
  try {
    const data = JSON.parse(response);
    
    // 处理 tools/list 响应 - 移除 outputSchema
    if (data.result && data.result.tools) {
      data.result.tools = data.result.tools.map(tool => {
        // 移除 outputSchema，让 Kiro 接受任意格式的响应
        const { outputSchema, ...rest } = tool;
        return rest;
      });
      toolsCache = data.result.tools;
    }
    
    // 处理 tools/call 响应 - 确保返回正确格式
    if (data.result && data.result.content) {
      // 如果 content 是数组，保持原样
      // 如果不是，包装成标准格式
      if (!Array.isArray(data.result.content)) {
        data.result.content = [{
          type: 'text',
          text: typeof data.result.content === 'string' 
            ? data.result.content 
            : JSON.stringify(data.result.content)
        }];
      } else {
        // 确保每个 content 项都有正确的格式
        data.result.content = data.result.content.map(item => {
          if (typeof item === 'string') {
            return { type: 'text', text: item };
          }
          if (item.type === 'text' && typeof item.text !== 'string') {
            return { type: 'text', text: JSON.stringify(item.text) };
          }
          return item;
        });
      }
    }
    
    return JSON.stringify(data);
  } catch (e) {
    // 解析失败，原样返回
    return response;
  }
}

// 转发 stdin 到 Claude 进程
stdinRl.on('line', (line) => {
  claudeProcess.stdin.write(line + '\n');
});

// 转发 Claude 输出到 stdout（经过转换）
rl.on('line', (line) => {
  const transformed = transformResponse(line);
  console.log(transformed);
});

// 处理进程退出
claudeProcess.on('close', (code) => {
  process.exit(code);
});

process.on('SIGINT', () => {
  claudeProcess.kill('SIGINT');
  process.exit(0);
});

process.on('SIGTERM', () => {
  claudeProcess.kill('SIGTERM');
  process.exit(0);
});
