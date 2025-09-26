import { EditorView, basicSetup } from 'codemirror';
import { EditorState } from '@codemirror/state';
import { json } from '@codemirror/lang-json';
import { linter } from '@codemirror/lint';
import { keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import { ViewPlugin } from '@codemirror/view';

// 辅助函数：计算位置对应的行号和列号
function getLineColumn(text, position) {
  const textBefore = text.substring(0, position);
  const lines = textBefore.split('\n');
  return {
    line: lines.length,
    column: lines[lines.length - 1].length + 1
  };
}

// 辅助函数：推断错误位置
function inferErrorPosition(text, errorMessage) {
  // 尝试从错误消息中提取位置
  const positionMatch = errorMessage.match(/position (\d+)/);
  if (positionMatch) {
    return parseInt(positionMatch[1]);
  }
  
  // 根据错误类型推断位置
  if (errorMessage.includes("Unexpected token ']'")) {
    return text.lastIndexOf(']');
  } else if (errorMessage.includes("Unexpected token '}'")) {
    return text.lastIndexOf('}');
  } else if (errorMessage.includes("Unexpected token")) {
    // 尝试提取具体字符
    const tokenMatch = errorMessage.match(/Unexpected token '([^']+)'/);
    if (tokenMatch) {
      const char = tokenMatch[1];
      const pos = text.lastIndexOf(char);
      if (pos !== -1) return pos;
    }
    
    // 查找常见无效字符
    const invalidChars = ['>', '<', '+', '-', '*', '/', '\\', '^', '&', '%', '#', '@', '!', '|', '~', '`', ';', '=', '？', '?', '，', '、', '。', '！'];
    let maxPos = -1;
    for (const char of invalidChars) {
      const pos = text.lastIndexOf(char);
      if (pos > maxPos) maxPos = pos;
    }
    return maxPos !== -1 ? maxPos : text.length - 1;
  }
  
  return text.length - 1;
}

// 辅助函数：检查并处理多余逗号
function handleExtraComma(text, position, errorMessage) {
  if (!errorMessage.includes("Unexpected token ']'") && !errorMessage.includes("Unexpected token '}'")) {
    return { position, message: `语法错误：意外的字符` };
  }
  
  const beforePosition = text.substring(0, position);
  const lastCommaIndex = beforePosition.lastIndexOf(',');
  
  if (lastCommaIndex === -1) {
    return { position, message: `语法错误：意外的字符` };
  }
  
  const afterComma = text.substring(lastCommaIndex + 1, position).trim();
  if (afterComma === '' || afterComma === '\n' || afterComma.match(/^\s*$/)) {
    return { 
      position: lastCommaIndex, 
      message: `语法错误：多余的逗号` 
    };
  }
  
  return { position, message: `语法错误：意外的字符` };
}

// 辅助函数：分发验证事件
function dispatchValidationEvent(view, isValid, errorMessage = null) {
  const event = new CustomEvent('jsonValidation', {
    detail: {
      isValid,
      content: view.state.doc.toString(),
      errorMessage,
      timestamp: Date.now()
    }
  });
  
  if (view.dom.parentElement) {
    view.dom.parentElement.dispatchEvent(event);
  }
}

// JSON 语法检查器
function jsonLinter(view) {
  const diagnostics = [];
  const text = view.state.doc.toString();
  
  if (text.trim() === '') {
    return diagnostics;
  }
  
  try {
    JSON.parse(text);
    dispatchValidationEvent(view, true);
  } catch (error) {
    const position = inferErrorPosition(text, error.message);
    const { position: errorPosition, message: baseMessage } = handleExtraComma(text, position, error.message);
    const { line, column } = getLineColumn(text, errorPosition);
    
    const enhancedMessage = `${baseMessage} (第${line}行，第${column}列)`;
    
    diagnostics.push({
      from: errorPosition,
      to: errorPosition + 1,
      severity: 'error',
      message: enhancedMessage
    });
    
    dispatchValidationEvent(view, false, enhancedMessage);
  }
  
  return diagnostics;
}

// 工具栏插件 - 添加格式化按钮
const toolbarPlugin = ViewPlugin.fromClass(class {
  constructor(view) {
    this.view = view;
    this.createToolbar();
  }
  
  createToolbar() {
    const toolbar = document.createElement('div');
    toolbar.className = 'json-editor-toolbar';
    toolbar.style.cssText = `
      display: flex;
      align-items: center;
      padding: 8px;
      background: #f5f5f5;
      border-bottom: 1px solid #ddd;
      border-radius: 4px 4px 0 0;
      font-size: 12px;
    `;
    
    // 格式化按钮
    const formatBtn = document.createElement('button');
    formatBtn.innerHTML = '📝 格式化';
    formatBtn.style.cssText = `
      background: #007acc;
      color: white;
      border: none;
      padding: 6px 12px;
      border-radius: 3px;
      cursor: pointer;
      font-size: 12px;
      margin-right: 8px;
      transition: background-color 0.2s;
    `;
    
    formatBtn.addEventListener('mouseenter', () => {
      formatBtn.style.backgroundColor = '#005a9e';
    });
    
    formatBtn.addEventListener('mouseleave', () => {
      formatBtn.style.backgroundColor = '#007acc';
    });
    
    formatBtn.addEventListener('click', () => {
      this.formatJSON();
    });
    
    // 状态显示
    const statusSpan = document.createElement('span');
    statusSpan.id = 'json-editor-status';
    statusSpan.style.cssText = `
      color: #666;
      font-size: 12px;
    `;
    
    toolbar.appendChild(formatBtn);
    toolbar.appendChild(statusSpan);
    
    // 将工具栏插入到编辑器前面
    this.view.dom.parentElement.insertBefore(toolbar, this.view.dom);
    
    // 监听验证事件来更新状态
    this.view.dom.parentElement.addEventListener('jsonValidation', (event) => {
      const { isValid, errorMessage } = event.detail;
      if (isValid) {
        statusSpan.textContent = '✅ JSON 格式正确';
        statusSpan.style.color = '#28a745';
      } else {
        statusSpan.textContent = `❌ ${errorMessage}`;
        statusSpan.style.color = '#dc3545';
      }
    });
  }
  
  formatJSON() {
    const content = this.view.state.doc.toString();
    
    try {
      const parsed = JSON.parse(content);
      const formatted = JSON.stringify(parsed, null, 2);
      
      this.view.dispatch({
        changes: {
          from: 0,
          to: this.view.state.doc.length,
          insert: formatted
        },
        selection: { anchor: 0 }
      });
      
      // 显示成功消息
      const statusSpan = document.getElementById('json-editor-status');
      if (statusSpan) {
        statusSpan.textContent = '✅ JSON 格式化完成';
        statusSpan.style.color = '#28a745';
        setTimeout(() => {
          statusSpan.textContent = '✅ JSON 格式正确';
        }, 2000);
      }
    } catch (error) {
      // 显示错误消息
      const statusSpan = document.getElementById('json-editor-status');
      if (statusSpan) {
        statusSpan.textContent = '❌ JSON 格式错误，无法格式化';
        statusSpan.style.color = '#dc3545';
      }
    }
  }
});

// 自动调整高度插件
const autoHeightPlugin = ViewPlugin.fromClass(class {
  constructor(view) {
    this.view = view;
    this.updateHeight();
  }
  
  update(update) {
    if (update.docChanged) {
      // 延迟更新高度，确保内容已经渲染
      setTimeout(() => this.updateHeight(), 0);
    }
  }
  
  updateHeight() {
    const editor = this.view.dom;
    const content = this.view.state.doc.toString();
    const lines = content.split('\n').length;
    
    // 计算所需高度：每行约20px + 一些padding
    const lineHeight = 20;
    const padding = 40;
    const calculatedHeight = Math.max(50, lines * lineHeight + padding);
    const maxHeight = 500;
    
    // 设置高度
    const finalHeight = Math.min(calculatedHeight, maxHeight);
    editor.style.height = `${finalHeight}px`;
    
    // 如果内容超过最大高度，显示滚动条
    if (calculatedHeight > maxHeight) {
      editor.style.overflow = 'auto';
    } else {
      editor.style.overflow = 'hidden';
    }
  }
});

// 创建 JSON 编辑器
function createJSONEditor(element, initialContent = '{}') {
  const state = EditorState.create({
    doc: initialContent,
    extensions: [
      basicSetup,
      json(),
      linter(jsonLinter),
      keymap.of([indentWithTab]),
      toolbarPlugin,
      autoHeightPlugin,
      EditorView.theme({
        '&': {
          minHeight: '50px',
          maxHeight: '500px',
          border: '1px solid #ccc',
          borderRadius: '4px',
          overflow: 'auto'
        },
        '.cm-content': {
          fontFamily: 'monospace',
          fontSize: '14px'
        },
        '.cm-lint-marker-error': {
          backgroundImage: "url('data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 24 24%27%3E%3Cpath fill=%27%23d73a49%27 d=%27M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z%27/%3E%3C/svg%3E')",
          backgroundSize: '16px 16px',
          backgroundRepeat: 'no-repeat',
          backgroundPosition: 'center'
        },
        '.cm-lint-marker-error.cm-lint-marker': {
          width: '16px',
          height: '16px',
          display: 'inline-block',
          marginRight: '4px'
        },
        '.cm-lint-marker-error.cm-lint-marker::after': {
          content: '""',
          position: 'absolute',
          top: '0',
          left: '0',
          right: '0',
          bottom: '0',
          backgroundColor: 'rgba(220, 53, 69, 0.1)',
          borderRadius: '2px'
        },
        '.cm-lint-marker-error.cm-lint-marker:hover': {
          backgroundColor: 'rgba(220, 53, 69, 0.2)'
        },
        '.cm-lint-marker-error.cm-lint-marker:hover::after': {
          backgroundColor: 'rgba(220, 53, 69, 0.2)'
        }
      })
    ]
  });
  
  return new EditorView({
    state,
    parent: element
  });
}

// JSON 格式化函数
function formatJSON(editor, indentSize = 2) {
  const content = editor.state.doc.toString();
  
  try {
    // 解析 JSON
    const parsed = JSON.parse(content);
    
    // 格式化 JSON
    const formatted = JSON.stringify(parsed, null, indentSize);
    
    // 更新编辑器内容
    editor.dispatch({
      changes: {
        from: 0,
        to: editor.state.doc.length,
        insert: formatted
      },
      selection: { anchor: 0 }
    });
    
    return true;
  } catch (error) {
    // 如果 JSON 无效，返回 false
    return false;
  }
}

// 导出函数供外部使用
export { createJSONEditor, formatJSON };

