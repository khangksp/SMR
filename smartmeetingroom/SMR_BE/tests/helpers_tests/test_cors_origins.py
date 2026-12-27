import os
import subprocess
import sys


def test_several_origins_are_split():
    env = {**os.environ, "CORS_ORIGINS": "https://a.example, https://b.example"}
    out = subprocess.run([sys.executable, "-c", "from config import Config; print(Config.CORS_ORIGINS)"],
                         env=env, capture_output=True, text=True, check=True).stdout
    assert out.strip().splitlines()[-1] == "['https://a.example', 'https://b.example']"
