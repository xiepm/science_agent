Option Explicit
Dim shell, files, home, runner, script, command, mode, rc
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
home = files.GetParentFolderName(WScript.ScriptFullName)
runner = shell.ExpandEnvironmentStrings("%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe")
script = files.GetBaseName(WScript.ScriptFullName) & ".ps1"
mode = 0
On Error Resume Next
shell.CurrentDirectory = home
command = """" & runner & """ -NoProfile -NonInteractive -File "".\" & script & """"
If WScript.Arguments.Count > 0 Then
    command = command & " -CheckOnly"
End If
If Err.Number = 0 Then rc = shell.Run(command, mode, True)
If Err.Number <> 0 Then
    MsgBox Err.Description, vbCritical, "PaperPilot"
    WScript.Quit 1
End If
If rc <> 0 And rc <> 2 Then
    MsgBox "PowerShell startup failed. Run the .cmd file in the same folder for details.", vbCritical, "PaperPilot"
End If
WScript.Quit rc
