' Banyi hidden launcher. Pure ASCII so wscript reads it identically on any code page.
' Derives the project root from this script's own location; no paths are hard-coded except Node's standard install and PATH fallback.
Option Explicit
Dim fso, shell, root, nodeExe, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
nodeExe = "C:\Program Files\nodejs\node.exe"
If Not fso.FileExists(nodeExe) Then nodeExe = "node.exe"
shell.CurrentDirectory = root
cmd = Chr(34) & nodeExe & Chr(34) & " " & Chr(34) & root & "\src\server.mjs" & Chr(34) & " --open"
shell.Run cmd, 0, False
