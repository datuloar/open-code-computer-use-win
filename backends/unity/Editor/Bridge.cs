using System;
using System.IO;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEditor;
using UnityEditorInternal;

namespace OpenCode.UnityBridge
{
    [InitializeOnLoad]
    internal static class Bridge
    {
        private static readonly string Root = Path.GetFullPath(Path.Combine(Application.dataPath, "../Temp/OpenCodeBridge"));
        private static readonly string Session = Guid.NewGuid().ToString("N");
        private static double next;
        private static readonly int Pid = System.Diagnostics.Process.GetCurrentProcess().Id;

        static Bridge()
        {
            if (AssetDatabase.IsAssetImportWorkerProcess()) return;
            Directory.CreateDirectory(Root);
            File.WriteAllText(Path.Combine(Root, "session"), Session);
            EditorApplication.update += Poll;
        }

        [Serializable]
        private class Reply
        {
            public int pid = Pid;
            public string version = Application.unityVersion;
            public string scene = SceneManager.GetActiveScene().name;
            public bool playing = EditorApplication.isPlaying;
            public bool paused = EditorApplication.isPaused;
            public bool active = !Application.isBatchMode && InternalEditorUtility.isApplicationActive;
            public bool busy = EditorApplication.isCompiling || EditorApplication.isUpdating ||
                EditorApplication.isPlayingOrWillChangePlaymode != EditorApplication.isPlaying;
            public int frame = Time.frameCount;
            public string error;
            public bool truncated;
            public List<string> objects = new List<string>();
        }

        private static void Visit(Transform item, string path, int depth, Reply result)
        {
            if (depth > 24 || result.objects.Count >= 500) { result.truncated = true; return; }
            string name = item.name;
            if (name.Length > 128) { name = name.Substring(0,128); result.truncated = true; }
            string here = path + "/" + name;
            result.objects.Add(here);
            for (int i=0; i<item.childCount; i++)
            {
                if (result.objects.Count >= 500) { result.truncated = true; break; }
                Visit(item.GetChild(i),here,depth+1,result);
            }
        }

        private static void Run(string action, Reply result)
        {
            if (action == "status") return;
            if (action == "hierarchy")
            {
                for (int i=0; i<SceneManager.sceneCount; i++)
                {
                    Scene scene = SceneManager.GetSceneAt(i);
                    if (!scene.isLoaded) continue;
                    foreach (GameObject obj in scene.GetRootGameObjects())
                        Visit(obj.transform,scene.name,0,result);
                }
                return;
            }
            if (result.active || result.busy) throw new InvalidOperationException("Editor active or busy");
            switch (action)
            {
                case "play": if (!result.playing) { EditorApplication.isPlaying=true; return; } break;
                case "stop": if (result.playing) { EditorApplication.isPlaying=false; return; } break;
                case "pause": if (result.playing && !result.paused) { EditorApplication.isPaused=true; return; } break;
                case "resume": if (result.playing && result.paused) { EditorApplication.isPaused=false; return; } break;
                case "step": if (result.playing && result.paused) { EditorApplication.Step(); return; } break;
            }
            throw new InvalidOperationException("Unsupported action or incorrect Play Mode state");
        }

        private static void Poll()
        {
            if (EditorApplication.timeSinceStartup < next) return;
            next = EditorApplication.timeSinceStartup + 0.10;
            string[] queue = Directory.GetFiles(Root,"*.request");
            if (queue.Length == 0) return;
            string request = queue[0];
            string claim = Path.Combine(Root,Session+".taken");
            try
            {
                File.Move(request,claim);
                string[] data = File.ReadAllText(claim).Split('|');
                File.Delete(claim);
                Guid id;
                long expires;
                long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                if (data.Length != 4 || !Guid.TryParseExact(data[0],"N",out id) || data[1]!=Session ||
                    !long.TryParse(data[2],out expires) || expires<now || expires>now+5000) return;
                Reply result = new Reply();
                try { Run(data[3],result); }
                catch (Exception ex) { result.error = ex.Message; }
                string reply = Path.Combine(Root,id.ToString("N")+".reply");
                File.WriteAllText(reply+".tmp",JsonUtility.ToJson(result));
                File.Move(reply+".tmp",reply);
            }
            catch (IOException) {}
        }
    }
}
